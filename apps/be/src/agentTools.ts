// What a Mind can do with its governed account beyond plain payments, as internal routes for the engine's tools
// (same three checks as /internal/v1/wallet/*: loopback, engine key, wallet token):
//   x402_fetch     pay for one HTTP request (x402) from the account: any x402 seller on this chain
//   fx_quote       a Uniswap v3 quote between two stablecoins (e.g. USDC -> EURC), an eth_call, nothing signed
//   fx_swap        that conversion through Uniswap's SwapRouter02 (approve + exactInputSingle), optionally paying a
//                  supplier directly
//   topup_credits  top up the owner's pay-as-you-go credits from the wallet (approve + Credits.deposit)
//   bridge_quote   a LI.FI route to another chain; bridge_send sends it (approve + LI.FI call), where the chain has it
// The account's on-chain allowlist (targets and selectors) bounds all of them; the daily caps are HelloPie's own check
// (`checkSpend`, Bloxchain has no amount limits) before anything that moves money is broadcast, and every such attempt is
// stored in agent_payments (so it counts against the cap and shows in the payment history and CSV). Only plain transfers
// can wait for review before settle, so a swap, top-up or bridge over the review threshold is refused instead. The
// engine asks the owner first (approval).
import type { IncomingMessage } from 'node:http'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { encodeFunctionData, erc20Abi, getAddress, type Address, type Hex } from 'viem'
import { z } from 'zod'
import { agentWallet, type ExecuteOutcome } from './agentWallet.ts'
import { abi, chain, explorerTx, stablecoin } from './chain.ts'
import { newId } from './crypto.ts'
import { query } from './db.ts'
import { HttpError, UPSTREAM_ERROR, readBody } from './http.ts'
import { tokenOf } from './payments.ts'
import { fxSchema, quoteFx, swapCalls } from './uniswap.ts'
import { checkSpend, fromUnits, sessionOf, toUnits } from './wallets.ts'
import { ensNameOf } from './ens.ts'

type Ctx = { userId: string; mindId: string }
type Out = { status: number; body: unknown } | null

/**
 * Stores a money move as a `pending` agent_payments row, then checks it against the daily cap (`checkSpend`). Moves
 * that are not plain transfers cannot wait for the time-locked review, so one over the review threshold is refused too.
 * A refusal is stored as `limit_exceeded`; `refusal` is null when the move may go ahead.
 */
async function startSpend(ctx: Ctx, move: { to: string; token: string; units: bigint; message: string; what: string }): Promise<{ id: string; refusal: string | null }> {
  const id = newId('pay')
  await query('insert into agent_payments (id, mind_id, to_account, token, amount_units, chain_id, status, message) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, ctx.mindId, move.to.toLowerCase(), move.token, move.units.toString(), chain.chainId, 'pending', move.message.slice(0, 500)])
  const spend = await checkSpend(ctx.mindId, move.token, move.units, id)
  const refusal = !spend.ok ? spend.message : spend.review ? `over the review threshold for ${move.token}: ${move.what} cannot wait for review, so use a smaller amount or ask the owner to raise it` : null
  if (refusal) await query(`update agent_payments set status = 'limit_exceeded', message = $2, updated_at = now() where id = $1`, [id, refusal])
  return { id, refusal }
}

/** Stores how a move started by `startSpend` ended (sent, failed or not_allowed), like fx_swap. */
async function finishSpend(id: string, out: ExecuteOutcome) {
  await query('update agent_payments set status = $2, tx_hash = $3, message = coalesce($4, message), updated_at = now() where id = $1',
    [id, out.status, out.status === 'sent' ? out.txHash : ('txHash' in out ? out.txHash ?? null : null), out.status === 'sent' ? null : out.message.slice(0, 500)])
}

// ---------------------------------------------------------------- x402

/** Only public https hosts: the backend never pays for (or reaches) something on its own network. */
export async function assertPublicHttps(raw: string): Promise<URL> {
  let u: URL
  try { u = new URL(raw) } catch { throw new HttpError(400, 'invalid_url') }
  if (u.protocol !== 'https:' || u.username || u.password) throw new HttpError(400, 'https_only')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addrs.length) throw new HttpError(400, 'unresolvable_host')
  const privateIp = (a: string) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a) || /^(::1|fc|fd|fe80)/i.test(a)
  if (addrs.some((a) => privateIp(a.address))) throw new HttpError(400, 'private_host')
  return u
}

const x402Schema = z.object({
  url: z.string().url().max(2000),
  method: z.enum(['GET', 'POST']).default('GET'),
  body: z.string().max(20_000).optional(),
  // The most the owner agreed to pay for this one request, in the token's decimal units (e.g. "0.05").
  maxAmount: z.string().regex(/^\d{1,6}(\.\d{1,18})?$/),
})

type Requirement = { scheme?: string; network?: string; asset?: string; payTo?: string; maxAmountRequired?: string; amount?: string; description?: string }

type Challenge = { version: 1 | 2; accepts: Requirement[]; resource?: unknown }

/**
 * Reads a 402 challenge: a v1 body (`x402Version: 1`, `accepts`) when the seller sends one, otherwise the v2
 * PAYMENT-REQUIRED header.
 */
async function challengeOf(res: Response): Promise<Challenge> {
  const body = await res.json().catch(() => null) as { x402Version?: number; accepts?: Requirement[] } | null
  if (body?.accepts?.length && (body.x402Version ?? 1) === 1) return { version: 1, accepts: body.accepts }
  const header = res.headers.get('payment-required')
  if (header) {
    try {
      const v2 = JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as { accepts?: Requirement[]; resource?: unknown }
      return { version: 2, accepts: v2.accepts ?? [], resource: v2.resource }
    } catch { /* nothing usable */ }
  }
  return { version: 2, accepts: body?.accepts ?? [] }
}

const onThisChain = (r: Requirement) => {
  const n = String(r.network ?? '').toLowerCase()
  return n === `eip155:${chain.chainId}` || n === chain.key || n === chain.name.toLowerCase().replace(/\s+/g, '-')
}

async function x402Fetch(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  const body = await readBody(req, x402Schema)
  const url = await assertPublicHttps(body.url)
  const init: RequestInit = { method: body.method, ...(body.body ? { body: body.body, headers: { 'content-type': 'application/json' } } : {}), redirect: 'manual' }
  // The Mind names itself by its ENS name where it has one (sellers may look it up; the others ignore the header).
  const ens = await ensNameOf(ctx.mindId).catch(() => null)
  const signed = async () => ({ ...(init.headers as Record<string, string> | undefined), ...(ens ? { 'x-agent-ens': ens } : {}) })
  // First without paying: a free answer costs nothing, and a 402 tells us the price before anything is signed.
  const first = await fetch(url, { ...init, headers: await signed(), signal: AbortSignal.timeout(20_000) }).catch(() => { throw new HttpError(UPSTREAM_ERROR, 'seller_unreachable') })
  if (first.status !== 402) return { status: 200, body: { paid: false, status: first.status, contentType: first.headers.get('content-type'), body: (await first.text()).slice(0, 20_000) } }
  const challenge = await challengeOf(first)
  const reqs = challenge.accepts.filter(onThisChain)
  const known = reqs.map((r) => ({ r, t: r.asset ? stablecoin(r.asset) : undefined })).filter((x) => x.t)
  if (!known.length) return { status: 200, body: { paid: false, status: 402, reason: 'no_payment_option_on_this_chain', accepts: reqs.slice(0, 5) } }
  const cheapest = known.map((x) => ({ ...x, units: BigInt(x.r.maxAmountRequired ?? x.r.amount ?? '0') })).sort((a, b) => (a.units < b.units ? -1 : 1))[0]
  const max = toUnits(body.maxAmount, cheapest.t!.decimals)
  const price = { amount: fromUnits(cheapest.units, cheapest.t!.decimals), token: cheapest.t!.symbol, payTo: cheapest.r.payTo ?? null }
  if (cheapest.units > max) return { status: 200, body: { paid: false, status: 402, reason: 'over_max_amount', price } }

  const session = await sessionOf(ctx.mindId)
  const id = newId('pay')
  await query('insert into agent_payments (id, mind_id, to_account, token, amount_units, chain_id, status, message) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, ctx.mindId, (cheapest.r.payTo ?? '').toLowerCase(), cheapest.t!.symbol, cheapest.units.toString(), chain.chainId, 'pending', `x402: ${url.host}${url.pathname}`.slice(0, 500)])
  const spend = await checkSpend(ctx.mindId, cheapest.t!.symbol, cheapest.units, id)
  if (!spend.ok || spend.review) {
    const message = !spend.ok ? spend.message : 'over the review threshold: x402 purchases cannot wait for review'
    await query(`update agent_payments set status = 'limit_exceeded', message = $2, updated_at = now() where id = $1`, [id, message])
    return { status: 200, body: { paid: false, status: 402, reason: 'limit_exceeded', message, price, paymentId: id } }
  }
  let paid: Response
  try {
    const requirement = challenge.version === 2 ? { ...cheapest.r, resource: challenge.resource } : cheapest.r
    const header = await agentWallet().signX402(session, requirement, challenge.version)
    const headers = { ...(await signed()), 'X-PAYMENT': header, ...(challenge.version === 2 ? { 'PAYMENT-SIGNATURE': header } : {}) }
    paid = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(150_000) })
  } catch (e) {
    const message = (e as Error).message.split('\n')[0].slice(0, 300)
    await query(`update agent_payments set status = 'failed', message = $2, updated_at = now() where id = $1`, [id, message])
    return { status: 200, body: { paid: false, status: 402, reason: 'payment_failed', message, price, paymentId: id } }
  }
  const receipt = paid.headers.get('payment-response') ?? paid.headers.get('x-payment-response')
  let txHash: string | undefined
  try { txHash = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString('utf8')).transaction : undefined } catch { /* no receipt */ }
  const ok = paid.status >= 200 && paid.status < 300
  await query('update agent_payments set status = $2, tx_hash = $3, updated_at = now() where id = $1', [id, ok ? 'sent' : 'failed', txHash ?? null])
  return { status: 200, body: { paid: ok, status: paid.status, price, paymentId: id, ...(txHash ? { txHash, explorer: explorerTx(txHash) } : {}), contentType: paid.headers.get('content-type'), body: (await paid.text()).slice(0, 20_000) } }
}

// ---------------------------------------------------------------- FX (Uniswap v3)

async function fxQuote(req: IncomingMessage): Promise<Out> {
  return { status: 200, body: await quoteFx(await readBody(req, fxSchema)) }
}

async function fxSwap(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  const b = await readBody(req, fxSchema)
  const session = await sessionOf(ctx.mindId)
  const built = await swapCalls(b, session.address)
  if (!('calls' in built)) return { status: 200, body: built.quote }
  const id = newId('pay')
  const recipient = (b.recipient ?? session.address).toLowerCase()
  await query('insert into agent_payments (id, mind_id, to_account, token, amount_units, chain_id, status, message) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, ctx.mindId, recipient, built.quote.sell.token, built.quote.units.in, chain.chainId, 'pending', `Uniswap swap ${built.quote.sell.amount} ${built.quote.sell.token} -> ${built.quote.buy.token}`])
  // Bloxchain has no amount limits: the daily cap is checked here. Swaps cannot go through the time-locked review
  // (only transfers do), so a swap over the review threshold is refused and the owner is asked instead.
  const spend = await checkSpend(ctx.mindId, built.quote.sell.token, BigInt(built.quote.units.in), id)
  const refusal = !spend.ok ? spend.message : spend.review ? `over the review threshold for ${built.quote.sell.token}: swap a smaller amount or ask the owner to raise it` : null
  if (refusal) {
    await query(`update agent_payments set status = 'limit_exceeded', message = $2, updated_at = now() where id = $1`, [id, refusal])
    return { status: 200, body: { status: 'limit_exceeded', message: refusal, paymentId: id } }
  }
  const out = await agentWallet().execute(session, built.calls)
  await query('update agent_payments set status = $2, tx_hash = $3, message = coalesce($4, message), updated_at = now() where id = $1',
    [id, out.status, out.status === 'sent' ? out.txHash : ('txHash' in out ? out.txHash ?? null : null), out.status === 'sent' ? null : out.message.slice(0, 500)])
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message, paymentId: id, ...('txHash' in out && out.txHash ? { txHash: out.txHash, explorer: explorerTx(out.txHash) } : {}) } }
  return {
    status: 200,
    body: {
      status: 'swapped', via: 'Uniswap v3', paymentId: id,
      sell: built.quote.sell, buy: built.quote.buy, minimum: { token: built.quote.buy.token, amount: fromUnits(built.minOut, stablecoin(built.quote.buy.token)!.decimals) },
      recipient: getAddress(recipient), txHash: out.txHash, explorer: explorerTx(out.txHash),
    },
  }
}

// ---------------------------------------------------------------- bridge (LI.FI)

// Base mainnet's USDC and EURC (Circle), for bridge prices read from mainnet while running on a testnet.
const BASE_MAINNET_TOKENS = [
  { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address, decimals: 6 },
  { symbol: 'EURC', address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42' as Address, decimals: 6 },
]

// Destination chains by name, for the model's words. LI.FI takes numeric chain ids.
const DEST_CHAINS: Record<string, number> = { ethereum: 1, base: 8453, arbitrum: 42161, optimism: 10, polygon: 137, bnb: 56, bsc: 56, avalanche: 43114, gnosis: 100, linea: 59144, scroll: 534352 }
const bridgeSchema = z.object({
  token: z.string().min(2).max(10).default('USDC'),
  amount: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/),
  toChain: z.string().min(2).max(20),
  toToken: z.string().min(2).max(10).optional(),
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional(),
})

async function lifiQuote(b: z.infer<typeof bridgeSchema>, fromAddress: Address) {
  const bridge = chain.bridge
  if (!bridge) throw new HttpError(409, 'bridge_not_on_this_chain')
  // On a testnet LI.FI has no routes: the price is read from Base mainnet (same tokens, real liquidity), nothing moves.
  const fromChain = bridge.contract ? chain.chainId : 8453
  const from = (bridge.contract ? chain.stablecoinList : BASE_MAINNET_TOKENS).find((t) => t.symbol.toLowerCase() === b.token.toLowerCase())
  if (!from) throw new HttpError(400, 'unknown_token')
  const toChain = DEST_CHAINS[b.toChain.trim().toLowerCase()] ?? Number(b.toChain)
  if (!Number.isInteger(toChain) || toChain <= 0) throw new HttpError(400, 'unknown_chain', { known: Object.keys(DEST_CHAINS) })
  const q = new URLSearchParams({ fromChain: String(fromChain), toChain: String(toChain), fromToken: from.address, toToken: b.toToken ?? b.token.toUpperCase(), fromAmount: toUnits(b.amount, from.decimals).toString(), fromAddress, toAddress: b.recipient ?? fromAddress, integrator: 'hellopie' })
  const res = await fetch(`${bridge.apiUrl}/quote?${q}`, { signal: AbortSignal.timeout(30_000) }).catch(() => { throw new HttpError(UPSTREAM_ERROR, 'bridge_unreachable') })
  const d = await res.json().catch(() => ({})) as any
  if (!res.ok || !d.estimate) return { ok: false as const, reason: String(d.message ?? `LI.FI answered ${res.status}`).slice(0, 200) }
  const toDecimals = Number(d.action?.toToken?.decimals ?? 6)
  return {
    ok: true as const, from, fromChain, toChain, d,
    summary: {
      from: { chain: fromChain === chain.chainId ? chain.name : 'Base', token: from.symbol, amount: b.amount },
      to: { chainId: toChain, token: String(d.action?.toToken?.symbol ?? b.toToken ?? ''), amount: fromUnits(d.estimate.toAmount, toDecimals), minAmount: fromUnits(d.estimate.toAmountMin, toDecimals), recipient: b.recipient ?? fromAddress },
      via: String(d.toolDetails?.name ?? d.tool ?? 'LI.FI'),
      seconds: Number(d.estimate.executionDuration ?? 0),
      feesUsd: [...(d.estimate.feeCosts ?? []), ...(d.estimate.gasCosts ?? [])].reduce((a: number, f: { amountUSD?: string }) => a + Number(f.amountUSD ?? 0), 0).toFixed(4),
    },
  }
}

async function bridgeQuote(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  const b = await readBody(req, bridgeSchema)
  const { address } = await sessionOf(ctx.mindId)
  const q = await lifiQuote(b, address)
  if (!q.ok) return { status: 200, body: { status: 'no_quote', reason: q.reason } }
  return { status: 200, body: { status: 'quoted', ...q.summary, canSend: !!chain.bridge?.contract, ...(chain.bridge?.contract ? {} : { note: `Price from Base mainnet: ${chain.name} has no bridge, so nothing can be sent from here.` }) } }
}

async function bridgeSend(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  if (!chain.bridge?.contract) throw new HttpError(409, 'bridge_not_on_this_chain')
  const b = await readBody(req, bridgeSchema)
  const session = await sessionOf(ctx.mindId)
  const q = await lifiQuote(b, session.address)
  if (!q.ok) return { status: 200, body: { status: 'no_quote', reason: q.reason } }
  const tx = q.d.transactionRequest as { to: Address; data: Hex; value?: string }
  // Only LI.FI's own contract, which must also be on the account's whitelist; anything else is refused here first.
  if (tx.to.toLowerCase() !== chain.bridge.contract.toLowerCase()) return { status: 200, body: { status: 'not_allowed', message: 'the bridge route uses a contract this wallet does not allow' } }
  const units = toUnits(b.amount, q.from.decimals)
  // The daily cap counts bridged amounts too, and the attempt shows in the payment history.
  const { id, refusal } = await startSpend(ctx, { to: q.summary.to.recipient, token: q.from.symbol, units, message: `LI.FI bridge ${b.amount} ${q.from.symbol} to chain ${q.toChain} via ${q.summary.via}`, what: 'a bridge transfer' })
  if (refusal) return { status: 200, body: { status: 'limit_exceeded', message: refusal, paymentId: id } }
  const out = await agentWallet().execute(session, [
    { to: q.from.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [tx.to, units] }) },
    { to: tx.to, data: tx.data, value: BigInt(tx.value ?? '0') },
  ])
  await finishSpend(id, out)
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message, paymentId: id } }
  return { status: 200, body: { status: 'sent', ...q.summary, paymentId: id, txHash: out.txHash, explorer: explorerTx(out.txHash), track: `https://scan.li.fi/tx/${out.txHash}` } }
}

// ---------------------------------------------------------------- credits top-up from the Mind's wallet

const topupSchema = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,6})?$/), token: z.string().default('USDC') })

async function topupCredits(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  if (!chain.contracts) throw new HttpError(503, 'credits_not_deployed')
  const b = await readBody(req, topupSchema)
  const t = tokenOf(b.token)
  if (!chain.contracts.creditTokens.some((a) => a.toLowerCase() === t.address.toLowerCase())) throw new HttpError(400, 'token_not_accepted_for_credits')
  const units = toUnits(b.amount, t.decimals)
  const [owner] = await query<{ wallet_address: string }>('select wallet_address from users where id = $1', [ctx.userId])
  if (!owner?.wallet_address.startsWith('0x')) throw new HttpError(403, 'demo_not_allowed')
  const session = await sessionOf(ctx.mindId)
  const credits = chain.contracts.credits
  // A top-up spends from the wallet like a payment: it counts against the daily cap and shows in the payment history
  // (counterparty: the Credits contract).
  const { id, refusal } = await startSpend(ctx, { to: credits, token: t.symbol, units, message: `Credits top-up for ${getAddress(owner.wallet_address)}`, what: 'a credits top-up' })
  if (refusal) return { status: 200, body: { status: 'limit_exceeded', message: refusal, paymentId: id } }
  const out = await agentWallet().execute(session, [
    { to: t.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [credits, units] }) },
    { to: credits, data: encodeFunctionData({ abi: abi.credits, functionName: 'deposit', args: [t.address, units, getAddress(owner.wallet_address)] }) },
  ])
  await finishSpend(id, out)
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message, paymentId: id } }
  return { status: 200, body: { status: 'topped_up', amount: fromUnits(units, t.decimals), token: t.symbol, account: getAddress(owner.wallet_address), paymentId: id, txHash: out.txHash, explorer: explorerTx(out.txHash) } }
}

export async function agentToolRoute(name: string, req: IncomingMessage, ctx: Ctx): Promise<Out> {
  if (req.method !== 'POST') return null
  if (name === 'x402_fetch') return x402Fetch(ctx, req)
  if (name === 'fx_quote') return fxQuote(req)
  if (name === 'fx_swap') return fxSwap(ctx, req)
  if (name === 'topup_credits') return topupCredits(ctx, req)
  if (name === 'bridge_quote') return bridgeQuote(ctx, req)
  if (name === 'bridge_send') return bridgeSend(ctx, req)
  return null
}
