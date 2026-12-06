// A Mind's wallet: a role on its owner's Bloxchain governed account (src/bloxchain.ts).
//
// Setup, once per Mind:
//   1. GET  …/wallet/plan      the backend makes the Mind's own key (stored encrypted, status `pending`) and answers what
//                              the owner mints: BasicFactory, the broadcaster (HelloPie's relayer), the time lock, and
//                              the whitelist the Mind will get.
//   2. The owner mints the account from their own wallet (BasicFactory.cloneBlox) in the browser.
//   3. POST …/wallet/setup     { account } → the next configuration step for the owner to sign (EIP-712): first the guard
//                              batch (register functions, whitelist targets), then the role batch (HELLOPIE_MIND).
//   4. POST …/wallet/setup/submit { signature } → the relayer broadcasts it; repeat 3–4 until `done`.
// The backend never holds the owner key: it cannot change the whitelist, add a role or move funds outside the Mind's
// grants. Amount caps are not on chain (Bloxchain has none): `checkSpend` enforces them here before every broadcast.
// Deleting a Mind never strands funds: the account stays the owner's.
import { encodeFunctionData, erc20Abi, getAddress, isAddress, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { z } from 'zod'
import { agentWallet, type StoredSession } from './agentWallet.ts'
import { accountInfo, broadcasterAddress, buildGuardBatch, buildRoleBatch, buildRevokeBatch, fromJson, isOfficialAccount, officialMint, plannedWhitelist, submitSetupStep, toJson, typedDataFor, basicFactorySendGasLimit, bloxNetwork, type SetupStep } from './bloxchain.ts'
import { chain, explorerTx } from './chain.ts'
import { config } from './config.ts'
import { decrypt, encrypt } from './crypto.ts'
import { query } from './db.ts'
import { HttpError } from './http.ts'

// The units of a stablecoin amount, from a decimal string with at most `decimals` places.
export function toUnits(amount: string, decimals: number): bigint {
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(amount.trim())
  if (!m || (m[2]?.length ?? 0) > decimals) throw new HttpError(400, 'invalid_amount', { decimals })
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt((m[2] ?? '').padEnd(decimals, '0') || '0')
}
export function fromUnits(units: bigint | string, decimals: number): string {
  const v = BigInt(units)
  const neg = v < 0n
  const a = neg ? -v : v
  const whole = a / 10n ** BigInt(decimals)
  const frac = (a % 10n ** BigInt(decimals)).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

// A try-out user's Mind, or an Attack Playground Mind (#129): no wallet of its own (try-outs never touch real funds).
export async function isDemoMind(mindId: string): Promise<boolean> {
  const [r] = await query<{ demo: boolean }>(
    'select u.is_demo or m.playground_attack is not null as demo from minds m join users u on u.id = m.user_id where m.id = $1', [mindId])
  return r?.demo === true
}

type Cap = { token: Address; symbol: string; limit: string; period: 'day' }
type Permissions = { caps: Cap[]; reviewOver: Record<string, string> }
type Row = { address: string | null; chain_id: number; session_public_key: string; session_ciphertext: string; permissions: Permissions; expires_at: Date; grant_tx: string | null; revoked_at: Date | null; status: 'pending' | 'active'; setup: unknown }

async function row(mindId: string): Promise<Row | null> {
  const [r] = await query<Row>('select address, chain_id, session_public_key, session_ciphertext, permissions, expires_at, grant_tx, revoked_at, status, setup from mind_agent_wallets where mind_id = $1 and chain_id = $2', [mindId, chain.chainId])
  return r ?? null
}

const live = (r: Row | null): r is Row & { address: string } => !!r && r.status === 'active' && !!r.address && !r.revoked_at

export async function hasWallet(mindId: string): Promise<boolean> {
  return live(await row(mindId))
}

const keyOf = (mindId: string, r: Row) => (JSON.parse(decrypt(config.secretsMasterKey, r.session_ciphertext, `session:${mindId}`)) as { privateKey: Hex }).privateKey

/** The Mind's account and key for its payment tools. 404 no_wallet; 409 session_revoked. */
export async function sessionOf(mindId: string): Promise<StoredSession & { address: Address; mindAddress: Address }> {
  if (await isDemoMind(mindId)) throw new HttpError(404, 'no_wallet')
  const r = await row(mindId)
  if (!r || r.status !== 'active' || !r.address) throw new HttpError(404, 'no_wallet')
  if (r.revoked_at) throw new HttpError(409, 'session_revoked')
  const account = getAddress(r.address)
  return { account, address: account, privateKey: keyOf(mindId, r), mindAddress: getAddress(r.session_public_key) }
}

/** Daily caps per dollar or euro stablecoin and the review threshold, from chains/chains.json. */
export function recommendedPermissions(dailyUsd = 10) {
  const caps: Cap[] = chain.stablecoinList.map((t) => ({ token: t.address, symbol: t.symbol, limit: (BigInt(dailyUsd) * 10n ** BigInt(t.decimals)).toString(), period: 'day' }))
  const reviewOver = Object.fromEntries(chain.stablecoinList.map((t) => [t.symbol, toUnits(config.reviewOverUsd, t.decimals).toString()]))
  const whitelist = plannedWhitelist().map((p) => ({ target: p.target, label: p.label, function: p.fn.signature, selector: p.fn.selector, what: p.fn.label }))
  return { chainId: chain.chainId, whitelist, caps, reviewOver, enforcedBy: { whitelist: 'chain', caps: 'backend', reviewOver: 'backend + chain time lock' } }
}

/** Step 1: the Mind's key (made once) and what the owner mints. */
export async function walletPlan(mindId: string) {
  if (await isDemoMind(mindId)) throw new HttpError(403, 'demo_not_allowed')
  if (!chain.bloxchain) throw new HttpError(503, 'bloxchain_not_configured')
  const relayer = broadcasterAddress()
  if (!relayer) throw new HttpError(503, 'broadcaster_not_configured')
  let r = await row(mindId)
  if (!r || r.revoked_at) {
    const privateKey = generatePrivateKey()
    const mind = privateKeyToAccount(privateKey).address
    await query(
      `insert into mind_agent_wallets (mind_id, chain_id, address, session_public_key, session_ciphertext, permissions, expires_at, status)
       values ($1, $2, null, $3, $4, $5, now() + interval '10 years', 'pending')
       on conflict (mind_id) do update set chain_id = excluded.chain_id, address = null, session_public_key = excluded.session_public_key,
         session_ciphertext = excluded.session_ciphertext, permissions = excluded.permissions, status = 'pending', setup = null,
         grant_tx = null, revoked_at = null, created_at = now()`,
      [mindId, chain.chainId, mind.toLowerCase(), encrypt(config.secretsMasterKey, JSON.stringify({ privateKey }), `session:${mindId}`), JSON.stringify(recommendedPermissions())],
    )
    r = (await row(mindId))!
  }
  const mint = officialMint()
  return {
    status: r.status,
    account: r.address ? getAddress(r.address) : null,
    mindKey: getAddress(r.session_public_key),
    mint: { factory: mint.factory, implementation: mint.implementation, sendGasLimit: basicFactorySendGasLimit(bloxNetwork()).toString(), broadcaster: relayer, timeLockPeriodSec: chain.bloxchain.timeLockPeriodSec, method: 'cloneBlox(address initialOwner,address broadcaster,address recovery,uint256 timeLockPeriodSec)' },
    permissions: r.permissions,
    whitelist: recommendedPermissions().whitelist,
  }
}

export const setupSchema = z.object({ account: z.string().refine(isAddress, 'an EVM address').transform((a) => getAddress(a)) })
export const submitSchema = z.object({ signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/, 'a 65-byte signature') })

type Pending = { account: Address; step: SetupStep }

/** Step 3: checks the account, then the next configuration step for the owner to sign, or `done`. */
export async function nextSetupStep(mindId: string, owner: Address | null, body: z.infer<typeof setupSchema>) {
  const r = await row(mindId)
  if (!r || r.revoked_at) throw new HttpError(409, 'plan_first')
  if (!owner) throw new HttpError(403, 'wallet_login_required')
  const account = body.account
  if (!(await isOfficialAccount(account))) throw new HttpError(400, 'not_an_official_account', { factory: officialMint().factory })
  const info = await accountInfo(account)
  if (info.owner.toLowerCase() !== owner.toLowerCase()) throw new HttpError(403, 'not_account_owner', { owner: info.owner })
  const relayer = broadcasterAddress()
  if (!relayer || !info.broadcasters.some((b) => b.toLowerCase() === relayer.toLowerCase())) throw new HttpError(400, 'broadcaster_missing', { broadcaster: relayer })
  const mind = getAddress(r.session_public_key)
  if (await agentWallet().hasSessionKey(account, mind)) {
    await query(`update mind_agent_wallets set address = $2, status = 'active', setup = null where mind_id = $1`, [mindId, account.toLowerCase()])
    return { done: true as const, wallet: await getWallet(mindId) }
  }
  const step = (await buildGuardBatch(account, info.owner)) ?? (await buildRoleBatch(account, info.owner, mind))
  await query('update mind_agent_wallets set address = $2, setup = $3 where mind_id = $1', [mindId, account.toLowerCase(), JSON.stringify(toJson({ account, step } satisfies Pending))])
  return { done: false as const, step: { kind: step.kind, typedData: toJson(await typedDataFor(account, step.unsigned)) } }
}

/** Step 4: broadcasts the step the owner signed, then answers the next one. */
export async function submitSetupSignature(mindId: string, owner: Address | null, body: z.infer<typeof submitSchema>) {
  const r = await row(mindId)
  if (!r?.setup) throw new HttpError(409, 'no_pending_step')
  const pending = fromJson<Pending>(r.setup)
  let txHash: Hex
  try {
    txHash = await submitSetupStep(pending.account, pending.step, body.signature as Hex)
  } catch (e) {
    throw new HttpError(422, 'setup_step_failed', { kind: pending.step.kind, reason: (e as Error).message.split('\n')[0].slice(0, 300) })
  }
  await query('update mind_agent_wallets set setup = null, grant_tx = case when $2 then $3 else grant_tx end where mind_id = $1', [mindId, pending.step.kind === 'role', txHash])
  return { submitted: { kind: pending.step.kind, txHash }, next: await nextSetupStep(mindId, owner, { account: pending.account }) }
}

/** Removing the Mind's key from the role: a role batch the owner signs (REVOKE_WALLET). */
export async function revokeStep(mindId: string, owner: Address | null) {
  const r = await row(mindId)
  if (!live(r)) throw new HttpError(404, 'no_wallet')
  const account = getAddress(r.address)
  const info = await accountInfo(account)
  if (!owner || info.owner.toLowerCase() !== owner.toLowerCase()) throw new HttpError(403, 'not_account_owner')
  const step = await buildRevokeBatch(account, info.owner, getAddress(r.session_public_key))
  await query('update mind_agent_wallets set setup = $2 where mind_id = $1', [mindId, JSON.stringify(toJson({ account, step } satisfies Pending))])
  return { step: { kind: step.kind, typedData: toJson(await typedDataFor(account, step.unsigned)) } }
}

export async function submitRevoke(mindId: string, body: z.infer<typeof submitSchema>) {
  const r = await row(mindId)
  if (!r?.setup) throw new HttpError(409, 'no_pending_step')
  const pending = fromJson<Pending>(r.setup)
  const txHash = await submitSetupStep(pending.account, pending.step, body.signature as Hex)
    .catch((e) => { throw new HttpError(422, 'setup_step_failed', { kind: 'revoke', reason: (e as Error).message.split('\n')[0].slice(0, 300) }) })
  await query('update mind_agent_wallets set revoked_at = now(), setup = null, session_ciphertext = $2 where mind_id = $1', [mindId, encrypt(config.secretsMasterKey, '{}', `session:${mindId}`)])
  return { txHash }
}

/** The owner changes the daily caps or the review threshold (backend-enforced, so no transaction). */
export const capsSchema = z.object({
  caps: z.array(z.object({ symbol: z.string(), limit: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/) })).max(10).optional(),
  reviewOver: z.record(z.string(), z.string().regex(/^\d{1,9}(\.\d{1,6})?$/)).optional(),
})
export async function setCaps(mindId: string, body: z.infer<typeof capsSchema>) {
  const r = await row(mindId)
  if (!r) throw new HttpError(404, 'no_wallet')
  const p: Permissions = { caps: [...(r.permissions.caps ?? [])], reviewOver: { ...(r.permissions.reviewOver ?? {}) } }
  for (const c of body.caps ?? []) {
    const t = chain.stablecoinList.find((s) => s.symbol.toLowerCase() === c.symbol.toLowerCase())
    if (!t) throw new HttpError(400, 'unknown_token', { accepted: chain.stablecoinList.map((s) => s.symbol) })
    p.caps = [...p.caps.filter((x) => x.symbol !== t.symbol), { token: t.address, symbol: t.symbol, limit: toUnits(c.limit, t.decimals).toString(), period: 'day' }]
  }
  for (const [symbol, amount] of Object.entries(body.reviewOver ?? {})) {
    const t = chain.stablecoinList.find((s) => s.symbol.toLowerCase() === symbol.toLowerCase())
    if (!t) throw new HttpError(400, 'unknown_token', { accepted: chain.stablecoinList.map((s) => s.symbol) })
    p.reviewOver[t.symbol] = toUnits(amount, t.decimals).toString()
  }
  await query('update mind_agent_wallets set permissions = $2 where mind_id = $1', [mindId, JSON.stringify(p)])
  return getWallet(mindId)
}

export async function getWallet(mindId: string) {
  const r = await row(mindId)
  if (!r) throw new HttpError(404, 'no_wallet')
  const address = r.address ? getAddress(r.address) : null
  const mindKey = getAddress(r.session_public_key)
  const [b, float, spent] = await Promise.all([
    address ? agentWallet().balances(address).catch(() => null) : null,
    agentWallet().balances(mindKey).catch(() => null),
    spentLast24h(mindId),
  ])
  const decimalsOf = (symbol: string) => chain.stablecoinList.find((t) => t.symbol === symbol)?.decimals ?? 6
  return {
    address,
    chainId: r.chain_id,
    status: r.status,
    explorer: address ? `${chain.explorer}/address/${address}` : null,
    native: b ? { symbol: chain.nativeSymbol, amount: fromUnits(b.native, 18) } : null,
    balances: b ? b.tokens.map((t) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals, amount: fromUnits(t.raw, t.decimals) })) : null,
    // The Mind key's own USDC float pays x402 sellers (the governed account has no ERC-1271 signature).
    x402Float: float ? { address: mindKey, balances: float.tokens.filter((t) => chain.stablecoinList.find((s) => s.symbol === t.symbol)?.x402).map((t) => ({ symbol: t.symbol, amount: fromUnits(t.raw, t.decimals) })) } : null,
    session: {
      // Field names kept from the previous wallet so the approval checks and the web app read the same shape.
      publicKey: mindKey,
      mindKey,
      expiresAt: r.expires_at.toISOString(),
      revoked: !!r.revoked_at,
      expired: false,
      grantTx: r.grant_tx,
      allowedContracts: plannedWhitelist().map((p) => ({ to: p.target, signature: p.fn.signature, label: p.label })),
      // `spent`: what counts against the cap now (last 24 h, the same sum `checkSpend` uses), so the cap left is limit - spent.
      spendCaps: (r.permissions.caps ?? []).map((c) => ({ token: c.token, symbol: c.symbol, limit: fromUnits(c.limit, decimalsOf(c.symbol)), period: c.period, spent: fromUnits(spent[c.symbol] ?? 0n, decimalsOf(c.symbol)) })),
      reviewOver: Object.fromEntries(Object.entries(r.permissions.reviewOver ?? {}).map(([s, u]) => [s, fromUnits(u, decimalsOf(s))])),
      enforcedBy: { whitelist: 'chain', caps: 'backend', review: 'backend + chain time lock' },
    },
  }
}

/** The daily cap for a token, in units (null: no cap on that token, so the Mind may not spend it). */
export async function spendCapOf(mindId: string, token: Address): Promise<{ limit: bigint; period: string } | null> {
  const r = await row(mindId)
  const c = (r?.permissions.caps ?? []).find((x) => x.token.toLowerCase() === token.toLowerCase())
  return c ? { limit: BigInt(c.limit), period: c.period } : null
}

/**
 * What a Mind used of its daily caps, per token symbol, in units: the last 24 h of sent, pending and reviewed payments
 * (refused, failed and canceled ones don't count). `excludeId` leaves out the attempt being checked. The one place this
 * sum is written: `checkSpend` and the wallet's `spendCaps[].spent` (read by the approval checks) both use it.
 */
export async function spentLast24h(mindId: string, excludeId?: string): Promise<Record<string, bigint>> {
  const rows = await query<{ token: string; spent: string }>(
    `select token, coalesce(sum(amount_units), 0)::text as spent from agent_payments
      where mind_id = $1 and status in ('sent', 'pending', 'pending_review') and created_at > now() - interval '24 hours' and ($2::text is null or id <> $2)
      group by token`,
    [mindId, excludeId ?? null])
  return Object.fromEntries(rows.map((r) => [r.token, BigInt(r.spent)]))
}

/**
 * Backend-enforced spend rules before a broadcast (Bloxchain has no amount limits): the token's daily cap over the last
 * 24 h of sent, pending and reviewed payments, and whether this amount needs the owner's review.
 */
export async function checkSpend(mindId: string, symbol: string, units: bigint, excludeId?: string): Promise<{ ok: true; review: boolean } | { ok: false; message: string }> {
  const r = await row(mindId)
  const t = chain.stablecoinList.find((s) => s.symbol === symbol)
  if (!r || !t) return { ok: false, message: 'no wallet' }
  const cap = (r.permissions.caps ?? []).find((c) => c.symbol === symbol)
  if (!cap) return { ok: false, message: `no daily cap is set for ${symbol}, so the Mind may not spend it` }
  const spent = (await spentLast24h(mindId, excludeId))[symbol] ?? 0n
  if (spent + units > BigInt(cap.limit)) {
    return { ok: false, message: `over the daily cap: ${fromUnits(spent, t.decimals)} of ${fromUnits(cap.limit, t.decimals)} ${symbol} already used in 24 h` }
  }
  const over = r.permissions.reviewOver?.[symbol]
  return { ok: true, review: over !== undefined && units > BigInt(over) }
}

// ---------------------------------------------------------------- the owner's guard test

// WETH, the OP Stack predeploy (the same address on Base and Base Sepolia). Never on the Mind role's whitelist, so its
// `transfer` is the plainest call the account must refuse on chain.
export const GUARD_TEST_TARGET = { address: '0x4200000000000000000000000000000000000006' as Address, label: 'WETH', function: 'transfer' }
const GUARD_REASONS = ['TargetNotWhitelisted', 'NoPermission', 'SignerNotAuthorized', 'ResourceNotFound', 'HandlerForSelectorMismatch', 'NotSupported']
export const GUARD_TEST_EVERY_MS = 60_000
const lastGuardTest = new Map<string, number>()
export const resetGuardTests = () => lastGuardTest.clear()

/** The error name the account reverted with, from the provider's message ("reverted on chain: TargetNotWhitelisted {…}"). */
export const guardReasonOf = (message: string) => GUARD_REASONS.find((r) => message.includes(r)) ?? 'reverted'

/**
 * The owner's proof that the Mind's role is bounded on chain (Bloxchain prize: an allowed and a rejected action). The
 * Mind's key tries a call that is NOT whitelisted, a 1 wei WETH `transfer` to the account itself, and the relayer
 * broadcasts it without simulation, so the account reverts it on chain. Nothing is stored (it is not a payment), nothing
 * can move, and it costs the relayer gas, so once a minute per Mind. Owners only; never demo or playground Minds.
 */
export async function guardTest(mindId: string): Promise<{ txHash: Hex; explorer: string; reason: string; target: typeof GUARD_TEST_TARGET }> {
  const now = Date.now()
  const last = lastGuardTest.get(mindId)
  if (last && now - last < GUARD_TEST_EVERY_MS) throw new HttpError(429, 'guard_test_rate_limited', { retryAfterSec: Math.ceil((GUARD_TEST_EVERY_MS - (now - last)) / 1000) })
  const session = await sessionOf(mindId)
  lastGuardTest.set(mindId, now)
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [session.account, 1n] })
  const out = await agentWallet().execute(session, [{ to: GUARD_TEST_TARGET.address, data }], { simulation: 'skip' })
  if (out.status === 'sent') throw new HttpError(500, 'guard_not_enforced', { txHash: out.txHash, explorer: explorerTx(out.txHash) })
  if (!out.txHash) throw new HttpError(502, 'guard_test_failed', { message: out.message })
  return { txHash: out.txHash, explorer: explorerTx(out.txHash), reason: out.status === 'not_allowed' ? guardReasonOf(out.message) : 'reverted', target: GUARD_TEST_TARGET }
}
