// A stand-in for the Mind's Bloxchain governed account (src/agentWallet.ts), in memory: balances per address and token,
// which Mind keys hold the HELLOPIE_MIND role on which account, and every call a Mind sent. Like the chain, the role may
// only call the (target, selector) pairs of the whitelist the backend plans (`plannedWhitelist` in src/bloxchain.ts):
// anything else is refused with `not_allowed`, and a call that sends the native coin too. There are no amount caps here:
// Bloxchain has none, the backend enforces the daily caps and the review threshold (`checkSpend` in src/wallets.ts)
// before it calls execute. Swap it in with setAgentWalletProvider.
//
// `connectWallet` stores an active wallet row for a Mind directly in Postgres (what the plan/setup flow ends with once
// the owner has signed both configuration batches), grants the Mind key the role here, and funds the account.
import { randomBytes } from 'node:crypto'
import { decodeFunctionData, erc20Abi, getAddress, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { AgentCall, AgentWalletProvider, ExecuteOutcome, StoredSession } from '../src/agentWallet.ts'

// The active chain's stablecoins (chains/chains.json, base-sepolia): what balances() reports, in this order.
export const TOKENS = {
  USDC: { symbol: 'USDC', address: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' as Address, decimals: 6 },
  EURC: { symbol: 'EURC', address: '0x808456652fdb597867f38412077A9182bf77359F' as Address, decimals: 6 },
}
export type Symbol = keyof typeof TOKENS
const LIST = [TOKENS.USDC, TOKENS.EURC]

type Executed = { account: Address; mind: Address; calls: AgentCall[]; outcome: ExecuteOutcome; simulation?: 'strict' | 'skip' }

const lc = (a: string) => a.toLowerCase()
export const randomAddress = () => getAddress(`0x${randomBytes(20).toString('hex')}`)
export const units = (amount: string, decimals = 6) => {
  const [w, f = ''] = amount.split('.')
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, '0') || '0')
}
const txHash = () => `0x${randomBytes(32).toString('hex')}` as Hex

const SWAP_ABI = [{ type: 'function', name: 'exactInputSingle', stateMutability: 'payable', inputs: [{ name: 'params', type: 'tuple', components: [
  { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'recipient', type: 'address' },
  { name: 'amountIn', type: 'uint256' }, { name: 'amountOutMinimum', type: 'uint256' }, { name: 'sqrtPriceLimitX96', type: 'uint160' },
] }], outputs: [{ name: 'amountOut', type: 'uint256' }] }] as const
const DEPOSIT_ABI = [{ type: 'function', name: 'deposit', stateMutability: 'nonpayable', inputs: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'account', type: 'address' }], outputs: [] }] as const

export const fakeWallet = {
  // address (lowercase) → native balance and token balances (token address lowercase → raw units).
  accounts: new Map<string, { native: bigint; tokens: Map<string, bigint> }>(),
  // governed account (lowercase) → Mind key addresses (lowercase) holding its HELLOPIE_MIND role.
  roles: new Map<string, Set<string>>(),
  executed: [] as Executed[],
  balanceReads: 0,
  // Tests force failures: the next `failNext` execute() calls answer `failed` (a relay error); `balancesDown` throws.
  failNext: 0,
  balancesDown: false,
  // Every x402 payment signed (by the Mind key's float); the header is a fake the test seller can recognise.
  signed: [] as { mind: Address; requirement: Record<string, unknown>; version: 1 | 2 }[],

  fund(address: string, token: Symbol, amount: string, native = 0n) {
    const a = this.account(address)
    a.tokens.set(lc(TOKENS[token].address), units(amount, TOKENS[token].decimals))
    if (native) a.native = native
  },
  account(address: string) {
    let a = this.accounts.get(lc(address))
    if (!a) this.accounts.set(lc(address), (a = { native: 0n, tokens: new Map() }))
    return a
  },
  balanceOf(address: string, token: Symbol) { return this.account(address).tokens.get(lc(TOKENS[token].address)) ?? 0n },
  move(from: string, to: string, token: string, amount: bigint) {
    const a = this.account(from)
    a.tokens.set(lc(token), (a.tokens.get(lc(token)) ?? 0n) - amount)
    const b = this.account(to)
    b.tokens.set(lc(token), (b.tokens.get(lc(token)) ?? 0n) + amount)
  },
  /** The owner's role batch: the Mind key joins the account's HELLOPIE_MIND role. */
  grantRole(account: string, mind: string) {
    let s = this.roles.get(lc(account))
    if (!s) this.roles.set(lc(account), (s = new Set()))
    s.add(lc(mind))
  },
  /** The owner's revoke batch: the Mind key leaves the role. */
  revokeRole(account: string, mind: string) { this.roles.get(lc(account))?.delete(lc(mind)) },
}

function refuse(status: 'failed' | 'not_allowed', message: string, last?: Hex): ExecuteOutcome {
  return { status, message, ...(last ? { txHash: last } : {}) }
}

export const fakeWalletProvider: AgentWalletProvider = {
  async balances(address) {
    fakeWallet.balanceReads++
    if (fakeWallet.balancesDown) throw new Error('rpc unreachable')
    const a = fakeWallet.account(address)
    return { native: a.native, tokens: LIST.map((t) => ({ ...t, raw: a.tokens.get(lc(t.address)) ?? 0n })) }
  },
  // One meta-transaction per call, in order, like bloxchainProvider: a refused call stops the rest; earlier ones stay sent.
  // With `simulation: 'skip'` a refused call is broadcast and reverts on chain, like the real account: the outcome
  // carries the reverted transaction's hash and the error the account reverted with.
  async execute(session: StoredSession, calls: AgentCall[], opts: { simulation?: 'strict' | 'skip' } = {}) {
    const mind = privateKeyToAccount(session.privateKey).address
    const record = (outcome: ExecuteOutcome) => {
      if (opts.simulation === 'skip' && outcome.status === 'not_allowed' && !outcome.txHash) outcome = { ...outcome, message: `reverted on chain: ${outcome.message}`, txHash: txHash() }
      fakeWallet.executed.push({ account: session.account, mind, calls, outcome, ...(opts.simulation ? { simulation: opts.simulation } : {}) })
      return outcome
    }
    if (fakeWallet.failNext > 0) { fakeWallet.failNext--; return record(refuse('failed', 'relay broadcast failed (500)')) }
    if (!fakeWallet.roles.get(lc(session.account))?.has(lc(mind))) return record(refuse('not_allowed', 'SignerNotAuthorized: the Mind key holds no role on this account'))
    // Read per call (src/bloxchain.ts reads config at import, after the test has set its env), so a test that sets
    // `chain.contracts` sees Credits on the whitelist.
    const { plannedWhitelist, FUNCTIONS } = await import('../src/bloxchain.ts')
    const whitelist = plannedWhitelist().map((w) => ({ target: w.target, selector: w.fn.selector, fn: w.fn }))
    let last: Hex | undefined
    for (const c of calls) {
      if (c.value && c.value > 0n) return record(refuse('not_allowed', 'the Mind cannot send the native coin', last))
      const selector = lc(c.data.slice(0, 10))
      const entry = whitelist.find((w) => lc(w.target) === lc(c.to) && lc(w.selector) === selector)
      if (!entry) {
        const targetKnown = whitelist.some((w) => lc(w.target) === lc(c.to))
        return record(refuse('not_allowed', targetKnown ? `NoPermission: ${selector} is not granted to the Mind on ${c.to}` : `TargetNotWhitelisted: ${c.to}`, last))
      }
      if (entry.fn === FUNCTIONS.swap) {
        const { args: [p] } = decodeFunctionData({ abi: SWAP_ABI, data: c.data })
        if ((fakeWallet.account(session.account).tokens.get(lc(p.tokenIn)) ?? 0n) < p.amountIn) return record(refuse('failed', 'STF: swap amount exceeds balance', last))
        fakeWallet.account(session.account).tokens.set(lc(p.tokenIn), (fakeWallet.account(session.account).tokens.get(lc(p.tokenIn)) ?? 0n) - p.amountIn)
        const to = fakeWallet.account(p.recipient)
        to.tokens.set(lc(p.tokenOut), (to.tokens.get(lc(p.tokenOut)) ?? 0n) + p.amountOutMinimum)
      } else if (entry.fn === FUNCTIONS.deposit) {
        const { args: [token, amount] } = decodeFunctionData({ abi: DEPOSIT_ABI, data: c.data })
        if ((fakeWallet.account(session.account).tokens.get(lc(token)) ?? 0n) < amount) return record(refuse('failed', 'deposit amount exceeds balance', last))
        fakeWallet.move(session.account, c.to, token, amount)
      } else {
        const decoded = decodeFunctionData({ abi: erc20Abi, data: c.data })
        if (decoded.functionName === 'transfer') {
          const [to, amount] = decoded.args as [Address, bigint]
          if ((fakeWallet.account(session.account).tokens.get(lc(c.to)) ?? 0n) < amount) return record(refuse('failed', 'ERC20: transfer amount exceeds balance', last))
          fakeWallet.move(session.account, to, c.to, amount)
        }
      }
      last = txHash()
    }
    return record(last ? { status: 'sent', txHash: last } : refuse('failed', 'nothing to send'))
  },
  async signX402(session, requirement, version) {
    const mind = privateKeyToAccount(session.privateKey).address
    fakeWallet.signed.push({ mind, requirement, version })
    return Buffer.from(JSON.stringify({ fake: true, version, payTo: requirement.payTo })).toString('base64')
  },
  async hasSessionKey(account, mindAddress) {
    return fakeWallet.roles.get(lc(account))?.has(lc(mindAddress)) ?? false
  },
}

/**
 * An active wallet for a Mind, as the setup flow leaves it: a governed account (random unless given) whose role holds a
 * fresh Mind key (unless `onChain: false`), the row stored with the key encrypted, daily caps per token (decimal
 * strings; USDC 1 by default) and the review threshold (REVIEW_OVER_USD for each stablecoin by default), and the account
 * funded (1 USDC unless given). Needs DATABASE_URL and SECRETS_MASTER_KEY set before the first call.
 */
export async function connectWallet(mindId: string, opts: { account?: Address; caps?: Partial<Record<Symbol, string>>; reviewOver?: Partial<Record<Symbol, string>>; fund?: Partial<Record<Symbol, string>>; onChain?: boolean; grantTx?: Hex } = {}) {
  const { config } = await import('../src/config.ts')
  const { encrypt } = await import('../src/crypto.ts')
  const { query } = await import('../src/db.ts')
  const { chain } = await import('../src/chain.ts')
  const account = opts.account ?? randomAddress()
  const privateKey = generatePrivateKey()
  const mindAddress = privateKeyToAccount(privateKey).address
  const caps = Object.entries(opts.caps ?? { USDC: '1' }).map(([sym, limit]) => ({ token: TOKENS[sym as Symbol].address, symbol: sym, limit: units(limit!).toString(), period: 'day' }))
  const reviewOver = Object.fromEntries(Object.entries(opts.reviewOver ?? { USDC: config.reviewOverUsd, EURC: config.reviewOverUsd }).map(([sym, v]) => [sym, units(v!).toString()]))
  await query(
    `insert into mind_agent_wallets (mind_id, chain_id, address, session_public_key, session_ciphertext, permissions, expires_at, grant_tx, status)
     values ($1, $2, $3, $4, $5, $6, now() + interval '10 years', $7, 'active')
     on conflict (mind_id) do update set address = excluded.address, session_public_key = excluded.session_public_key, session_ciphertext = excluded.session_ciphertext,
       permissions = excluded.permissions, grant_tx = excluded.grant_tx, status = 'active', setup = null, revoked_at = null`,
    [mindId, chain.chainId, account.toLowerCase(), mindAddress.toLowerCase(), encrypt(config.secretsMasterKey, JSON.stringify({ privateKey }), `session:${mindId}`), JSON.stringify({ caps, reviewOver }), opts.grantTx ?? null],
  )
  if (opts.onChain !== false) fakeWallet.grantRole(account, mindAddress)
  for (const [sym, amount] of Object.entries(opts.fund ?? { USDC: '1' })) fakeWallet.fund(account, sym as Symbol, amount!)
  return { account, address: account, mindAddress, privateKey }
}
