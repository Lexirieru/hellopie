// The paid API (src/x402Sell.ts), end to end against a fake x402 facilitator. Any agent may buy (no identity gate; an
// optional `x-agent-ens` header names the caller): no payment -> 402 with the price; a payment the facilitator refuses ->
// 402 and nothing settled; no Uniswap price -> 503 and nothing settled; a valid one -> the price, settled once, with the
// receipt. The Uniswap price is a fake (setSellDeps), and quoteFx itself is checked against a fake quoter (setQuoter).
// Run: bun run test (needs `docker compose up -d postgres`).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomBytes } from 'node:crypto'

const API_KEY = 'x402-test-key'
const PAY_TO = '0x6C96Ada0D740C1fb6b41b7DFF2d071c1B641337d'
let verifyAnswer: Record<string, unknown> = { isValid: true, payer: '0x1111111111111111111111111111111111111111' }
const facilitatorCalls: { path: string; key: string; body: any }[] = []
const facilitator = createServer((req: IncomingMessage, res) => {
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    facilitatorCalls.push({ path: req.url ?? '', key: String(req.headers['x-api-key'] ?? ''), body: JSON.parse(raw || '{}') })
    const out = req.url === '/verify' ? verifyAnswer
      : req.url === '/settle' ? { success: true, transaction: '0xabc0000000000000000000000000000000000000000000000000000000000def', network: 'eip155:84532', payer: '0x1111111111111111111111111111111111111111' }
      : {}
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out))
  })
})
await new Promise<void>((r) => facilitator.listen(0, r))
process.env.X402_FACILITATOR_URL = `http://127.0.0.1:${(facilitator.address() as AddressInfo).port}`
process.env.X402_API_KEY = API_KEY
process.env.X402_PAY_TO = PAY_TO
process.env.ENGINE_URL = 'http://127.0.0.1:1'
process.env.ENGINE_API_KEY = 'x402-test-engine-key'
process.env.DATABASE_URL ??= 'postgresql://hellopie:hellopie-dev-only@localhost:55432/hellopie'
process.env.SECRETS_MASTER_KEY = randomBytes(32).toString('base64')
delete process.env.CHAIN
delete process.env.BILLER_PRIVATE_KEY

const { server } = await import('../src/server.ts')
const { pool } = await import('../src/db.ts')
const { setSellDeps, FX_QUOTE_PATH } = await import('../src/x402Sell.ts')

// The Uniswap price, replaced (no chain in tests); `quoteAnswer` switches it to no_quote for one test.
let quoteAnswer: 'quoted' | 'no_quote' = 'quoted'
const quoted: { sell: string; buy: string; amount: string }[] = []
setSellDeps({
  async quote(b) {
    quoted.push({ sell: b.sell, buy: b.buy, amount: b.amount })
    if (quoteAnswer === 'no_quote') return { status: 'no_quote' as const, reason: 'pool returned nothing' }
    return { status: 'quoted' as const, sell: { token: b.sell, amount: b.amount }, buy: { token: b.buy, amount: '0.9358' }, rate: 0.9358, fee: '0.0005', feeTier: 500, source: 'Uniswap v3', chain: 'Base Sepolia', canSwap: true, units: { in: '1000000', out: '935800' } }
  },
})

let base = ''
before(async () => { await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
after(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  await new Promise<void>((r) => facilitator.close(() => r()))
  await pool.end()
})

const ask = JSON.stringify({ sell: 'USDC', buy: 'EURC', amount: '1' })
async function call(extra: Record<string, string> = {}, body = ask) {
  return fetch(`${base}${FX_QUOTE_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', ...extra }, body })
}
const payment = Buffer.from(JSON.stringify({ x402Version: 2, payload: { signature: '0xsig', authorization: {} } })).toString('base64')

test('any agent without a payment gets the price as an x402 v2 challenge, to X402_PAY_TO (no identity gate)', async () => {
  const res = await call()
  assert.equal(res.status, 402)
  const challenge = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? '', 'base64').toString('utf8'))
  assert.deepEqual(await res.json(), challenge)
  assert.equal(challenge.x402Version, 2)
  const [req] = challenge.accepts
  assert.equal(req.network, 'eip155:84532')
  assert.equal(req.asset, '0x036CbD53842c5426634e7929541eC2318f3dCF7e', 'USDC on Base Sepolia')
  assert.equal(req.amount, '10000', '$0.01 in 6 decimals')
  assert.equal(req.payTo, PAY_TO)
  assert.deepEqual(req.extra, { name: 'USDC', version: '2' })
  assert.equal(facilitatorCalls.length, 0)
  assert.equal(quoted.length, 0, 'no price is read before a payment')
})

test('a bad body is 400 before any challenge or facilitator call', async () => {
  for (const body of ['not json', JSON.stringify({ sell: 'USDC' }), JSON.stringify({ sell: 'USDC', buy: 'EURC', amount: 'lots' })]) {
    const res = await call({ 'payment-signature': payment }, body)
    assert.equal(res.status, 400, body)
  }
  assert.equal(facilitatorCalls.length, 0)
})

test('a payment the facilitator refuses: 402 payment_invalid, never settled, no price read', async () => {
  verifyAnswer = { isValid: false, invalidReason: 'insufficient_funds' }
  try {
    const res = await call({ 'payment-signature': payment })
    assert.equal(res.status, 402)
    assert.deepEqual(await res.json().then((j) => [j.error, j.reason]), ['payment_invalid', 'insufficient_funds'])
    assert.deepEqual(facilitatorCalls.map((c) => c.path), ['/verify'])
    assert.equal(quoted.length, 0)
  } finally {
    verifyAnswer = { isValid: true }
    facilitatorCalls.length = 0
  }
})

test('no Uniswap price after a valid payment: 503 no_quote and nothing settled', async () => {
  quoteAnswer = 'no_quote'
  try {
    const res = await call({ 'payment-signature': payment })
    assert.equal(res.status, 503)
    assert.deepEqual(await res.json(), { error: 'no_quote', reason: 'pool returned nothing', note: 'Nothing was charged.' })
    assert.deepEqual(facilitatorCalls.map((c) => c.path), ['/verify'])
  } finally {
    quoteAnswer = 'quoted'
    facilitatorCalls.length = 0
    quoted.length = 0
  }
})

test('an agent that pays gets the Uniswap price and the receipt; settled once, with the API key; x-agent-ens is echoed', async () => {
  const res = await call({ 'payment-signature': payment, 'x-agent-ens': 'buyer.agents.eth' })
  assert.equal(res.status, 200, await res.clone().text())
  const body = await res.json()
  assert.equal(body.status, 'quoted')
  assert.equal(body.source, 'Uniswap v3')
  assert.equal(body.buy.amount, '0.9358')
  assert.equal(body.agentEns, 'buyer.agents.eth')
  assert.deepEqual(quoted, [{ sell: 'USDC', buy: 'EURC', amount: '1' }])
  const receipt = JSON.parse(Buffer.from(res.headers.get('payment-response') ?? '', 'base64').toString('utf8'))
  assert.equal(receipt.transaction, '0xabc0000000000000000000000000000000000000000000000000000000000def')
  assert.deepEqual(body.payment, receipt)
  assert.deepEqual(facilitatorCalls.map((c) => c.path), ['/verify', '/settle'])
  assert.equal(facilitatorCalls[0].key, '', '/verify is open: no key sent')
  assert.equal(facilitatorCalls[1].key, API_KEY)
  assert.equal(facilitatorCalls[1].body.paymentRequirements.payTo, PAY_TO)
  assert.equal(facilitatorCalls[1].body.paymentPayload.x402Version, 2)
  facilitatorCalls.length = 0
  quoted.length = 0
})

test('the seller works without x-agent-ens too (the header is informational)', async () => {
  const res = await call({ 'x-payment': payment })
  assert.equal(res.status, 200, await res.clone().text())
  assert.equal((await res.json()).agentEns, undefined)
  facilitatorCalls.length = 0
  quoted.length = 0
})

test('quoteFx reads the Uniswap quoter for USDC -> EURC (fake quoter): amounts, rate, fee tier and the 0.05% fee', async () => {
  const { quoteFx, setQuoter } = await import('../src/uniswap.ts')
  const asked: unknown[] = []
  setQuoter(async (tokenIn, tokenOut, amountIn, fee) => { asked.push([tokenIn, tokenOut, amountIn, fee]); return 935_800n })
  const q = await quoteFx({ sell: 'USDC', buy: 'EURC', amount: '1' })
  assert.deepEqual(asked, [['0x036CbD53842c5426634e7929541eC2318f3dCF7e', '0x808456652fdb597867f38412077A9182bf77359F', 1_000_000n, 500]])
  assert.deepEqual(q, { status: 'quoted', sell: { token: 'USDC', amount: '1' }, buy: { token: 'EURC', amount: '0.9358' }, rate: 0.9358, fee: '0.0005', feeTier: 500, source: 'Uniswap v3', chain: 'Base Sepolia', canSwap: true, units: { in: '1000000', out: '935800' } })
  // A pool that answers nothing, or a quoter that throws, is no_quote (never a made-up price).
  setQuoter(async () => 0n)
  assert.equal((await quoteFx({ sell: 'USDC', buy: 'EURC', amount: '1' })).status, 'no_quote')
  setQuoter(async () => { throw new Error('execution reverted') })
  assert.deepEqual(await quoteFx({ sell: 'EURC', buy: 'USDC', amount: '2' }), { status: 'no_quote', reason: 'execution reverted' })
})
