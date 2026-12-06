// Bloxchain governed accounts: the Mind's wallet.
//
// Each Mind acts from its owner's Bloxchain BasicAccount (cloned from Bloxchain's official BasicFactory). Roles:
//   owner        the owner's EOA. Signs every configuration change and approves or cancels reviewed payments.
//   broadcaster  HelloPie's relayer (BLOXCHAIN_BROADCASTER_PRIVATE_KEY). Pays gas; can only submit what someone with a
//                signing grant signed, and only inside the account's whitelist.
//   recovery     a third address the owner picks.
//   HELLOPIE_MIND a custom role holding one key per Mind (generated and stored encrypted by this backend). It may only
//                *sign* requests (SIGN_META_REQUEST_AND_APPROVE) for a few selectors on a few whitelisted targets.
//
// What is enforced on chain: which contracts (targets) and which functions (selectors) the Mind's key can reach, and who
// may sign or broadcast. Anything else reverts (`TargetNotWhitelisted`, `NoPermission`). What is NOT on chain: amounts.
// Bloxchain has no spend limits, so the daily caps and the review threshold are checked by this backend before it
// broadcasts (src/payments.ts, src/agentWallet.ts). Large payments go through review-before-settle: the broadcaster opens
// a time-locked request (executeWithTimeLock) and nothing moves until the owner approves it with a signed meta-tx (or
// cancels it).
import officialFile from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' }
import {
  BasicFactory, GuardController, RuntimeRBAC, MetaTransactionSigner, EngineBlox, TxAction, TxStatus,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC_SEL, GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC_SEL, RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
  GuardConfigActionType, RoleConfigActionType,
  guardConfigBatchExecutionParams, encodeAddTargetToWhitelist, encodeRegisterFunction,
  roleConfigBatchExecutionParams, encodeCreateRole, encodeAddWallet, encodeRevokeWallet, encodeAddFunctionToRole,
  createBitmapFromActions, getBitValue, resolveOfficialNetwork, getOfficialAddress, getOfficialBasicMint,
  basicFactorySendGasLimit, metaTxDeadlineFor, readInnerOutcomes, explainError, ALL_ERROR_ABI,
  type MetaTransaction, type OfficialAddressesFile, type GuardConfigAction, type RoleConfigAction,
} from '@bloxchain/sdk'
import { createWalletClient, http, keccak256, toFunctionSelector, toHex, type Address, type Hex, type PublicClient, type TransactionReceipt, type WalletClient } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { chain, dataSuffix, rpc, viemChain } from './chain.ts'
import { config } from './config.ts'

export const MIND_ROLE_NAME = 'HELLOPIE_MIND'
export const MIND_ROLE = keccak256(toHex(MIND_ROLE_NAME))
const META_TX_TTL_SEC = 3600
// Gas for an owner-signed configuration batch, sized from its action count. Two numbers per batch:
//   inner  the meta-tx `gasLimit` (part of what the owner signs, so fixed before signing): the cap EngineBlox gives the
//          batch's own execution (`target.call{gas: gasLimit}`). Too low and the inner record ends FAILED.
//   outer  the broadcast tx's `gas`: the inner cap plus the outer work (signature check, storing the tx record with its
//          execution params, which grows with the batch). Too low and the whole tx reverts out of gas.
// eth_estimateGas is not used: a failed inner call does not revert the outer tx, so an estimate can settle on a limit
// where the inner batch runs out of gas (Bloxchain's own provisioner also passes explicit gas). Fixed 3M/5M limits broke
// once the whitelist grew to Credits.deposit (guard 0x2c547c64…: 2.91M of 3M; role 0xbaca473d…: 4.85M of 5M; both out of
// gas on Base Sepolia, 6 Dec 2026). Measured per action on a Base Sepolia fork (9-action guard batch: 1.26M inner of
// 3.49M total; 13-action role batch: 1.69M inner of 5.27M total): about 140k inner and 250k–275k outer work. The
// budgets below are about 2x that, and the outer limit stays under EIP-7825's 2^24 per-tx cap (Base Sepolia's block
// gas limit is 120M).
export const BATCH_GAS = { innerBase: 500_000n, innerPerAction: 300_000n, outerBase: 500_000n, outerPerAction: 400_000n, maxOuter: 15_000_000n } as const
const outerFor = (inner: bigint, actions: bigint) => inner + BATCH_GAS.outerBase + BATCH_GAS.outerPerAction * actions
/** Most actions one batch may carry so its outer limit fits `BATCH_GAS.maxOuter`; more go to a further setup step. */
export const MAX_BATCH_ACTIONS = Number((BATCH_GAS.maxOuter - BATCH_GAS.innerBase - BATCH_GAS.outerBase) / (BATCH_GAS.innerPerAction + BATCH_GAS.outerPerAction))
export function batchGas(actions: number): { inner: bigint; outer: bigint } {
  if (!Number.isInteger(actions) || actions < 1 || actions > MAX_BATCH_ACTIONS) throw new Error(`a configuration batch carries 1..${MAX_BATCH_ACTIONS} actions, not ${actions}`)
  const n = BigInt(actions)
  const inner = BATCH_GAS.innerBase + BATCH_GAS.innerPerAction * n
  return { inner, outer: outerFor(inner, n) }
}

/** One governed function the Mind may sign for. `builtIn` = registered by BasicAccount itself (ERC-20 transfer). */
export type GovernedFunction = { signature: string; selector: Hex; operationName: string; builtIn: boolean; label: string }

const fn = (signature: string, operationName: string, label: string, builtIn = false): GovernedFunction =>
  ({ signature, selector: toFunctionSelector(signature), operationName, builtIn, label })

export const FUNCTIONS = {
  transfer: fn('transfer(address,uint256)', 'ERC20_TRANSFER', 'Send a stablecoin', true),
  approve: fn('approve(address,uint256)', 'HELLOPIE_ERC20_APPROVE', 'Let Uniswap or Credits pull a stablecoin'),
  // SwapRouter02's exactInputSingle (no deadline field), selector 0x04e45aaf.
  swap: fn('exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))', 'HELLOPIE_UNISWAP_SWAP', 'Swap on Uniswap v3'),
  deposit: fn('deposit(address,uint256,address)', 'HELLOPIE_CREDITS_DEPOSIT', 'Top up HelloPie credits'),
} as const

export const operationTypeOf = (f: GovernedFunction) => keccak256(toHex(f.operationName)) as Hex

/** The whitelist this backend asks the owner to set: (function, target) pairs, from chains/chains.json. */
export function plannedWhitelist(): { fn: GovernedFunction; target: Address; label: string }[] {
  const out: { fn: GovernedFunction; target: Address; label: string }[] = []
  for (const t of chain.stablecoinList) {
    out.push({ fn: FUNCTIONS.transfer, target: t.address, label: t.symbol })
    out.push({ fn: FUNCTIONS.approve, target: t.address, label: t.symbol })
  }
  if (chain.uniswap) out.push({ fn: FUNCTIONS.swap, target: chain.uniswap.swapRouter02, label: 'Uniswap SwapRouter02' })
  if (chain.contracts?.credits) out.push({ fn: FUNCTIONS.deposit, target: chain.contracts.credits, label: 'HelloPie Credits' })
  return out
}

// ---------------------------------------------------------------- network and keys

export function bloxNetwork() {
  if (!chain.bloxchain) throw new Error(`Bloxchain is not configured for ${chain.name} in chains/chains.json`)
  return resolveOfficialNetwork(officialFile as unknown as OfficialAddressesFile, chain.chainId)
}

export const officialMint = () => getOfficialBasicMint(bloxNetwork())
const guardDefs = () => getOfficialAddress(bloxNetwork(), 'GuardControllerDefinitions')
const rbacDefs = () => getOfficialAddress(bloxNetwork(), 'RuntimeRBACDefinitions')

let broadcasterClient: WalletClient | undefined
export function broadcaster(): { address: Address; wallet: WalletClient } {
  if (!config.bloxBroadcasterKey) throw new Error('BLOXCHAIN_BROADCASTER_PRIVATE_KEY is not set')
  const account = privateKeyToAccount(config.bloxBroadcasterKey as Hex)
  // The ERC-8021 tag rides on every transaction the relayer sends.
  broadcasterClient ??= createWalletClient({ account, chain: viemChain, transport: http(), ...(dataSuffix ? { dataSuffix } : {}) }) as WalletClient
  return { address: account.address, wallet: broadcasterClient }
}
export const broadcasterAddress = (): Address | null => (config.bloxBroadcasterKey ? privateKeyToAccount(config.bloxBroadcasterKey as Hex).address : null)

const pc = () => rpc() as PublicClient
const controller = (account: Address, wallet?: WalletClient) => new GuardController(pc(), wallet, account, viemChain)

// One broadcaster, one nonce: every submission goes through this queue so two Minds paying at once never collide.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

// ---------------------------------------------------------------- reads

export type AccountInfo = { account: Address; owner: Address; broadcasters: Address[]; recovery: Address; timeLockPeriodSec: bigint }

export async function accountInfo(account: Address): Promise<AccountInfo> {
  const c = controller(account)
  const [owner, broadcasters, recovery, timeLockPeriodSec] = await Promise.all([c.owner(), c.getBroadcasters(), c.getRecovery(), c.getTimeLockPeriodSec()])
  return { account, owner, broadcasters: broadcasters as Address[], recovery, timeLockPeriodSec }
}

/** True when the mint is official (cloned from the pinned BasicFactory) — the backend never relays for anything else. */
export async function isOfficialAccount(account: Address): Promise<boolean> {
  const { factory } = officialMint()
  return new BasicFactory(pc(), undefined, factory, viemChain).isClone(account).catch(() => false)
}

/** Does this wallet hold the Mind role on the account? (Permissioned read: read as the broadcaster.) */
export async function holdsMindRole(account: Address, wallet: Address): Promise<boolean> {
  const reader = new RuntimeRBAC(pc(), broadcaster().wallet, account, viemChain)
  const wallets = await reader.getAuthorizedWallets(MIND_ROLE).catch(() => [] as Address[])
  return wallets.some((w) => w.toLowerCase() === wallet.toLowerCase())
}

// ---------------------------------------------------------------- setup (owner-signed configuration)

/** The two configuration batches the owner signs once: the guard batch (functions + whitelist), then the role batch. */
export type SetupStep = { kind: 'guard' | 'role'; unsigned: MetaTransaction }

async function unsignedNew(account: Address, signer: Address, handlerSelector: Hex, tx: { target: Address; gasLimit: bigint; operationType: Hex; executionSelector: Hex; executionParams: Hex }): Promise<MetaTransaction> {
  const c = controller(account)
  const metaTxParams = await c.createMetaTxParams(account, handlerSelector, TxAction.SIGN_META_REQUEST_AND_APPROVE, await metaTxDeadlineFor(pc(), META_TX_TTL_SEC), 0n, signer)
  const signerTool = new MetaTransactionSigner(pc(), undefined, account, viemChain)
  return signerTool.createUnsignedMetaTransactionForNew({ requester: signer, value: 0n, ...tx }, metaTxParams)
}

async function supportedFunctions(account: Address): Promise<string[]> {
  return (await controller(account, broadcaster().wallet).getSupportedFunctions()).map((s) => s.toLowerCase())
}

async function whitelisted(account: Address, selector: Hex): Promise<Address[]> {
  return controller(account, broadcaster().wallet).getFunctionWhitelistTargets(selector).catch(() => [] as Address[])
}

/** Guard batch: register approve/swap/deposit and whitelist each (function, target). Null when nothing is missing. */
export async function buildGuardBatch(account: Address, owner: Address): Promise<SetupStep | null> {
  const actions: GuardConfigAction[] = []
  const plan = plannedWhitelist()
  const supported = await supportedFunctions(account)
  for (const f of new Set(plan.map((p) => p.fn))) {
    if (f.builtIn || supported.includes(f.selector.toLowerCase())) continue
    actions.push({ actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pc(), guardDefs(), f.signature, f.operationName, [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE]) })
  }
  const current = new Map<Hex, string[]>()
  for (const p of plan) {
    if (!current.has(p.fn.selector)) current.set(p.fn.selector, (await whitelisted(account, p.fn.selector)).map((a) => a.toLowerCase()))
    if (current.get(p.fn.selector)!.includes(p.target.toLowerCase())) continue
    actions.push({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pc(), guardDefs(), p.fn.selector, p.target) })
  }
  if (!actions.length) return null
  // Registrations come first, so a cut never whitelists a selector before it is registered. What does not fit is still
  // missing next time, so `nextSetupStep` answers another guard step (only if the whitelist ever outgrows one batch).
  const batch = actions.slice(0, MAX_BATCH_ACTIONS)
  const unsigned = await unsignedNew(account, owner, GC_SEL.GUARD_CONFIG_BATCH_META_SELECTOR as Hex, {
    target: account, gasLimit: batchGas(batch.length).inner, operationType: GC_OP.CONTROLLER_CONFIG_BATCH as Hex,
    executionSelector: GC_SEL.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, executionParams: guardConfigBatchExecutionParams(pc(), guardDefs(), batch),
  })
  return { kind: 'guard', unsigned }
}

const bitmap = (actions: TxAction[]) => getBitValue(createBitmapFromActions(actions))

/**
 * Role batch: create HELLOPIE_MIND with the Mind's key as its only wallet; the Mind may sign request-and-approve for the
 * governed functions, the broadcaster may execute them (and open time-locked review requests for transfers), and the
 * owner may approve or cancel those reviews by signature. Built for a fresh account (run once per account).
 */
export async function buildRoleBatch(account: Address, owner: Address, mindWallet: Address): Promise<SetupStep> {
  const R = GC_SEL.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex
  const T = GC_SEL.EXECUTE_WITH_TIMELOCK_SELECTOR as Hex
  const fns = [...new Set(plannedWhitelist().map((p) => p.fn))]
  const add = (role: Hex, selector: Hex, actions: TxAction[], handlers: Hex[]): RoleConfigAction =>
    ({ actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc(), rbacDefs(), role, { functionSelector: selector, grantedActionsBitmap: bitmap(actions), handlerForSelectors: handlers }) })
  // A runtime-registered selector must self-reference its handler list; the built-in transfer schema names the handler.
  const handlersOf = (f: GovernedFunction) => (f.builtIn ? [R] : [f.selector])
  const actions: RoleConfigAction[] = [
    { actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(pc(), rbacDefs(), MIND_ROLE_NAME, 1n) },
    { actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(pc(), rbacDefs(), MIND_ROLE, mindWallet) },
    add(MIND_ROLE, R, [TxAction.SIGN_META_REQUEST_AND_APPROVE], [R]),
    ...fns.map((f) => add(MIND_ROLE, f.selector, [TxAction.SIGN_META_REQUEST_AND_APPROVE], handlersOf(f))),
    ...fns.map((f) => add(EngineBlox.BROADCASTER_ROLE as Hex, f.selector,
      f === FUNCTIONS.transfer
        ? [TxAction.EXECUTE_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_TIME_DELAY_REQUEST, TxAction.EXECUTE_META_APPROVE, TxAction.EXECUTE_META_CANCEL]
        : [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
      handlersOf(f))),
    // Review-before-settle: the broadcaster opens the time-locked request, the owner signs approve or cancel.
    add(EngineBlox.BROADCASTER_ROLE as Hex, T, [TxAction.EXECUTE_TIME_DELAY_REQUEST], [T]),
    add(EngineBlox.OWNER_ROLE as Hex, FUNCTIONS.transfer.selector, [TxAction.SIGN_META_APPROVE, TxAction.SIGN_META_CANCEL], [R]),
  ]
  // One batch (CREATE_ROLE is not repeatable, so this batch is not split): batchGas throws if it ever outgrows the cap.
  const unsigned = await unsignedNew(account, owner, RBAC_SEL.ROLE_CONFIG_BATCH_META_SELECTOR as Hex, {
    target: account, gasLimit: batchGas(actions.length).inner, operationType: RBAC_OP.ROLE_CONFIG_BATCH as Hex,
    executionSelector: RBAC_SEL.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, executionParams: roleConfigBatchExecutionParams(pc(), rbacDefs(), actions),
  })
  return { kind: 'role', unsigned }
}

/** Takes the Mind's key out of HELLOPIE_MIND (the role and its grants stay, so a new key can be added later). */
export async function buildRevokeBatch(account: Address, owner: Address, mindWallet: Address): Promise<SetupStep> {
  const actions: RoleConfigAction[] = [{ actionType: RoleConfigActionType.REVOKE_WALLET, data: encodeRevokeWallet(pc(), rbacDefs(), MIND_ROLE, mindWallet) }]
  const unsigned = await unsignedNew(account, owner, RBAC_SEL.ROLE_CONFIG_BATCH_META_SELECTOR as Hex, {
    target: account, gasLimit: batchGas(actions.length).inner, operationType: RBAC_OP.ROLE_CONFIG_BATCH as Hex,
    executionSelector: RBAC_SEL.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, executionParams: roleConfigBatchExecutionParams(pc(), rbacDefs(), actions),
  })
  return { kind: 'role', unsigned }
}

/** The EIP-712 payload the owner's wallet signs for a step (eth_signTypedData_v4). */
export async function typedDataFor(account: Address, unsigned: MetaTransaction) {
  return new MetaTransactionSigner(pc(), undefined, account, viemChain).buildTypedData(unsigned)
}

/**
 * The broadcast tx's gas for a signed batch, from the inner limit the owner signed (batchGas, so the action count is read
 * back from it). A step stored before this sizing (fixed 3M/5M inner) gets the same rule, capped at `maxOuter`.
 */
export function outerGasFor(unsigned: MetaTransaction): bigint {
  const inner = BigInt(unsigned.txRecord.params.gasLimit)
  const over = inner > BATCH_GAS.innerBase ? inner - BATCH_GAS.innerBase : 0n
  const actions = (over + BATCH_GAS.innerPerAction - 1n) / BATCH_GAS.innerPerAction || 1n
  const g = outerFor(inner, actions)
  return g > BATCH_GAS.maxOuter ? BATCH_GAS.maxOuter : g
}

/** Broadcasts an owner-signed configuration batch and checks the inner record completed. */
export async function submitSetupStep(account: Address, step: SetupStep, signature: Hex): Promise<Hex> {
  const signed = { ...step.unsigned, signature }
  const gas = outerGasFor(step.unsigned)
  return serial(async () => {
    const { address, wallet } = broadcaster()
    const r = step.kind === 'guard'
      ? await controller(account, wallet).guardConfigBatchRequestAndApprove(signed, { from: address, gas, simulationMode: 'warn-only' })
      : await new RuntimeRBAC(pc(), wallet, account, viemChain).roleConfigBatchRequestAndApprove(signed, { from: address, gas, simulationMode: 'warn-only' })
    const receipt = await r.wait()
    assertCompleted(receipt, account, `${step.kind} batch`)
    return r.hash
  })
}

function assertCompleted(receipt: TransactionReceipt, account: Address, label: string) {
  if (receipt.status !== 'success') throw new BloxError('failed', `${label}: transaction reverted`, receipt.transactionHash)
  const outcomes = readInnerOutcomes(receipt, { address: account, abi: ALL_ERROR_ABI })
  const bad = outcomes.find((o) => Number(o.status) !== TxStatus.COMPLETED)
  if (bad) throw new BloxError('failed', `${label}: inner record ${bad.txId} ended ${bad.statusName ?? bad.status}${bad.failure ? ` (${bad.failure.errorName})` : ''}`, receipt.transactionHash)
}

// ---------------------------------------------------------------- the Mind's calls

export class BloxError extends Error {
  constructor(readonly kind: 'not_allowed' | 'failed', message: string, readonly txHash?: Hex) { super(message) }
}

/** Which governed function a call is, from its first four bytes. */
export function functionOf(data: Hex): GovernedFunction | undefined {
  const sel = data.slice(0, 10).toLowerCase()
  return Object.values(FUNCTIONS).find((f) => f.selector.toLowerCase() === sel)
}

const INNER_GAS: Record<string, bigint> = { transfer: 120_000n, approve: 100_000n, swap: 400_000n, deposit: 250_000n }
const gasFor = (f: GovernedFunction | undefined) => INNER_GAS[Object.entries(FUNCTIONS).find(([, v]) => v === f)?.[0] ?? ''] ?? 300_000n

const NOT_ALLOWED = new Set(['TargetNotWhitelisted', 'NoPermission', 'SignerNotAuthorized', 'ResourceNotFound', 'HandlerForSelectorMismatch', 'NotSupported'])

function explain(e: unknown): BloxError {
  if (e instanceof BloxError) return e
  const why = explainError(e, { abi: ALL_ERROR_ABI })
  return new BloxError(NOT_ALLOWED.has(why.errorName) ? 'not_allowed' : 'failed', why.kind === 'revert' ? `${why.errorName}${why.message ? `: ${why.message}` : ''}`.slice(0, 300) : why.message.split('\n')[0].slice(0, 300))
}

/** Why a mined transaction reverted: replays it with eth_call on the block before and decodes the error by name. */
async function revertReason(hash: Hex, block: bigint): Promise<string> {
  try {
    const tx = await pc().getTransaction({ hash })
    await pc().call({ to: tx.to!, data: tx.input, account: tx.from, blockNumber: block - 1n })
    return 'reverted on chain'
  } catch (e) {
    const why = explainError(e, { abi: ALL_ERROR_ABI })
    return `reverted on chain: ${why.errorName}${Object.keys(why.args).length ? ` ${JSON.stringify(why.args, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))}` : ''}`.slice(0, 300)
  }
}

/**
 * The Mind's key signs one call as a request-and-approve meta-transaction; the broadcaster submits it. The account checks
 * on chain that the Mind's key holds the role, that the function is granted and that the target is whitelisted.
 * `simulation: 'skip'` lands a refused call on chain as a reverted transaction (the demo of a rejected action).
 */
export async function executeAsMind(account: Address, mindKey: Hex, call: { to: Address; data: Hex }, opts: { simulation?: 'strict' | 'skip' } = {}): Promise<Hex> {
  const mind = privateKeyToAccount(mindKey)
  const f = functionOf(call.data)
  if (!f && opts.simulation !== 'skip') throw new BloxError('not_allowed', `function ${call.data.slice(0, 10)} is not one the Mind may call`)
  return serial(async () => {
    const { address, wallet } = broadcaster()
    try {
      const unsigned = await unsignedNew(account, mind.address, GC_SEL.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex, {
        target: call.to, gasLimit: gasFor(f), operationType: f ? operationTypeOf(f) : keccak256(toHex('UNKNOWN')),
        executionSelector: call.data.slice(0, 10) as Hex, executionParams: `0x${call.data.slice(10)}` as Hex,
      })
      const signed = await new MetaTransactionSigner(pc(), undefined, account, viemChain).signMetaTransaction(unsigned, mind.address, mindKey)
      const skip = opts.simulation === 'skip'
      const r = await controller(account, wallet).requestAndApproveExecution(signed, { from: address, simulationMode: skip ? 'skip' : 'strict', ...(skip ? { gas: 1_000_000n } : {}) })
      const receipt = await r.wait()
      if (receipt.status !== 'success') throw new BloxError('not_allowed', await revertReason(r.hash, receipt.blockNumber), r.hash)
      assertCompleted(receipt, account, 'call')
      return r.hash
    } catch (e) { throw explain(e) }
  })
}

// ---------------------------------------------------------------- review before settle

/** Opens a time-locked transfer request (status PENDING on chain). Nothing moves until the owner approves. */
export async function requestReview(account: Address, call: { to: Address; data: Hex }): Promise<{ txHash: Hex; txId: bigint }> {
  const f = functionOf(call.data)
  if (f !== FUNCTIONS.transfer) throw new BloxError('not_allowed', 'only stablecoin transfers go through review')
  return serial(async () => {
    const { address, wallet } = broadcaster()
    try {
      const r = await controller(account, wallet).executeWithTimeLock(call.to, 0n, f.selector, `0x${call.data.slice(10)}` as Hex, gasFor(f), operationTypeOf(f), { from: address })
      const receipt = await r.wait()
      if (receipt.status !== 'success') throw new BloxError('failed', 'review request reverted', r.hash)
      const pending = await controller(account, wallet).getPendingTransactions(address)
      return { txHash: r.hash, txId: pending[pending.length - 1] }
    } catch (e) { throw explain(e) }
  })
}

/** What the owner signs to approve or cancel a reviewed request (EIP-712, from the owner's wallet). */
export async function reviewDecisionToSign(account: Address, owner: Address, txId: bigint, decision: 'approve' | 'cancel') {
  const c = controller(account)
  const handler = (decision === 'approve' ? GC_SEL.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR : GC_SEL.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR) as Hex
  const action = decision === 'approve' ? TxAction.SIGN_META_APPROVE : TxAction.SIGN_META_CANCEL
  const params = await c.createMetaTxParams(account, handler, action, await metaTxDeadlineFor(pc(), META_TX_TTL_SEC), 0n, owner)
  const signer = new MetaTransactionSigner(pc(), undefined, account, viemChain)
  const unsigned = await signer.createUnsignedMetaTransactionForExisting(txId, params)
  return { unsigned, typedData: await signer.buildTypedData(unsigned) }
}

export async function submitReviewDecision(account: Address, unsigned: MetaTransaction, signature: Hex, decision: 'approve' | 'cancel'): Promise<Hex> {
  return serial(async () => {
    const { address, wallet } = broadcaster()
    try {
      const signed = { ...unsigned, signature }
      const c = controller(account, wallet)
      const r = decision === 'approve' ? await c.approveTimeLockExecutionWithMetaTx(signed, { from: address }) : await c.cancelTimeLockExecutionWithMetaTx(signed, { from: address })
      const receipt = await r.wait()
      if (receipt.status !== 'success') throw new BloxError('failed', `${decision} reverted`, r.hash)
      if (decision === 'approve') assertCompleted(receipt, account, 'approve')
      return r.hash
    } catch (e) { throw explain(e) }
  })
}

// ---------------------------------------------------------------- JSON transport for meta-transactions (bigints)

export const toJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x)))
export const fromJson = <T>(v: unknown): T => JSON.parse(JSON.stringify(v), (_k, x) => (typeof x === 'string' && /^\d+n$/.test(x) ? BigInt(x.slice(0, -1)) : x)) as T

export { officialFile, basicFactorySendGasLimit }
