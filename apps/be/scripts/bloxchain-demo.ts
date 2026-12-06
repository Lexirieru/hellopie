// End-to-end proof of the Mind wallet on Base Sepolia, with real transactions:
//   1. mint a Bloxchain BasicAccount from the owner's key (official BasicFactory), broadcaster = HelloPie's relayer
//   2. owner signs the guard batch (register approve/swap/deposit, whitelist USDC, EURC, SwapRouter02[, Credits])
//   3. owner signs the role batch (HELLOPIE_MIND with a fresh Mind key)
//   4. ALLOWED: the Mind key pays 0.01 USDC from the account to a supplier       -> COMPLETED on chain
//   5. ALLOWED: the Mind key swaps 0.05 USDC to EURC on Uniswap v3 (pays in EUR)  -> COMPLETED on chain
//   6. REJECTED: the Mind key tries `transfer` on WETH (not whitelisted)          -> reverted on chain (TargetNotWhitelisted)
//   7. ALLOWED: the Mind key tops up HelloPie credits for the owner: approve 0.05 USDC to Credits, then
//      Credits.deposit(USDC, 0.05, owner); the owner's credit balance on Credits must grow by 50000 micro-USD
//   8. REVIEW: a time-locked 0.02 USDC transfer, then the owner approves it by signature (review before settle)
//   9. REVIEW CANCEL: a time-locked 0.01 USDC transfer, then the owner cancels it by signature (nothing moves)
//
// Usage (from apps/be): node --env-file=.env --import tsx scripts/bloxchain-demo.ts [--account 0x…]
// Env: DEMO_OWNER_PRIVATE_KEY (owner EOA, funds the account with USDC), BLOXCHAIN_BROADCASTER_PRIVATE_KEY (relayer, pays
// gas), DEMO_RECOVERY_ADDRESS, optional DEMO_SUPPLIER (recipient of the payments; default: a fresh address).
// Writes the receipts to scripts/out/bloxchain-demo-<timestamp>.json (gitignored). Never prints a key.
import { mkdirSync, writeFileSync } from 'node:fs'
import { BasicFactory } from '@bloxchain/sdk'
import { createWalletClient, encodeFunctionData, erc20Abi, getAddress, http, parseAbi, type Address, type Hex, type TypedDataDefinition, type TypedDataDomain, type WalletClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { accountInfo, basicFactorySendGasLimit, bloxNetwork, broadcaster, buildGuardBatch, buildRoleBatch, executeAsMind, holdsMindRole, officialMint, outerGasFor, requestReview, reviewDecisionToSign, submitReviewDecision, submitSetupStep, typedDataFor, BloxError, type SetupStep } from '../src/bloxchain.ts'
import { chain, explorerTx, rpc, viemChain } from '../src/chain.ts'
import { swapCalls } from '../src/uniswap.ts'

const env = (k: string) => { const v = (process.env[k] ?? '').trim(); if (!v) throw new Error(`${k} is not set`); return v }
const owner = privateKeyToAccount(env('DEMO_OWNER_PRIVATE_KEY') as Hex)
const recovery = getAddress(env('DEMO_RECOVERY_ADDRESS'))
const supplier = getAddress(process.env.DEMO_SUPPLIER?.trim() || privateKeyToAccount(generatePrivateKey()).address)
const ownerWallet = createWalletClient({ account: owner, chain: viemChain, transport: http() }) as WalletClient
const usdc = chain.stablecoinList.find((t) => t.symbol === 'USDC')!
const WETH = '0x4200000000000000000000000000000000000006' as Address
const log: Record<string, unknown> = { chain: chain.name, chainId: chain.chainId, owner: owner.address, recovery, supplier, startedAt: new Date().toISOString() }
const step = (k: string, v: unknown) => { log[k] = v; console.log(`- ${k}:`, typeof v === 'string' ? v : JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) }
const signTyped = async (account: Address, unsigned: Parameters<typeof typedDataFor>[1]) => {
  // The SDK builds the payload with its own loose types; viem's generic signTypedData can't infer from them, so the
  // argument is cast to viem's TypedDataDefinition once (EIP712Domain is left out: viem adds it itself).
  const td = await typedDataFor(account, unsigned) as unknown as { domain: TypedDataDomain; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }
  const { EIP712Domain: _drop, ...types } = td.types
  return owner.signTypedData({ domain: td.domain, types, primaryType: td.primaryType, message: td.message } as unknown as TypedDataDefinition)
}

async function mint(): Promise<Address> {
  const arg = process.argv.indexOf('--account')
  if (arg > 0) return getAddress(process.argv[arg + 1])
  const { factory } = officialMint()
  const f = new BasicFactory(rpc(), ownerWallet, factory, viemChain, basicFactorySendGasLimit(bloxNetwork()))
  const r = await f.cloneBlox({ initialOwner: owner.address, broadcaster: broadcaster().address, recovery, timeLockPeriodSec: BigInt(chain.bloxchain!.timeLockPeriodSec) }, { from: owner.address, simulationMode: 'warn-only' })
  const receipt = await r.wait()
  const account = f.cloneAddressFromReceipt(receipt)
  if (!account) throw new Error(`mint ${r.hash} has no BloxCloned log`)
  step('mint', { account, txHash: r.hash, explorer: explorerTx(r.hash) })
  return account
}

async function main() {
  const account = await mint()
  const info = await accountInfo(account)
  step('account', { account, owner: info.owner, broadcasters: info.broadcasters, recovery: info.recovery, timeLockPeriodSec: info.timeLockPeriodSec })

  const mindKey = generatePrivateKey()
  const mind = privateKeyToAccount(mindKey).address
  step('mindKey', mind)

  // The same steps the API answers (POST …/wallet/setup): guard batches until nothing is missing (one today), then the role
  // batch. Gas is sized from each batch's action count (src/bloxchain.ts batchGas); the receipt's gasUsed is logged next
  // to the limits so a growing whitelist shows up before it runs out of gas.
  const gasOf = async (hash: Hex, s: SetupStep) => ({ gasUsed: (await rpc().getTransactionReceipt({ hash })).gasUsed, innerLimit: s.unsigned.txRecord.params.gasLimit, outerLimit: outerGasFor(s.unsigned) })
  for (let i = 1, guard = await buildGuardBatch(account, owner.address); guard; i++, guard = await buildGuardBatch(account, owner.address)) {
    const txHash = await submitSetupStep(account, guard, await signTyped(account, guard.unsigned))
    step(i === 1 ? 'guardBatch' : `guardBatch${i}`, { txHash, ...(await gasOf(txHash, guard)) })
  }
  const role = await buildRoleBatch(account, owner.address, mind)
  const roleTx = await submitSetupStep(account, role, await signTyped(account, role.unsigned))
  step('roleBatch', { txHash: roleTx, ...(await gasOf(roleTx, role)) })
  step('mindHoldsRole', await holdsMindRole(account, mind))

  // Fund the account with 0.2 USDC from the owner (an ordinary transfer, not through the account).
  const fund = await ownerWallet.writeContract({ account: owner, chain: viemChain, address: usdc.address, abi: erc20Abi, functionName: 'transfer', args: [account, 200_000n] })
  await rpc().waitForTransactionReceipt({ hash: fund })
  step('fundAccount', { txHash: fund, amount: '0.2 USDC' })

  // 4. allowed payment
  const pay = await executeAsMind(account, mindKey, { to: usdc.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [supplier, 10_000n] }) })
  step('allowedPayment', { amount: '0.01 USDC', to: supplier, txHash: pay, explorer: explorerTx(pay) })

  // 5. allowed swap: USDC -> EURC on Uniswap v3, EURC lands at the supplier (the European supplier story)
  const built = await swapCalls({ sell: 'USDC', buy: 'EURC', amount: '0.05', slippageBps: 100, recipient: supplier }, account)
  if ('calls' in built) {
    let last: Hex | undefined
    for (const c of built.calls) last = await executeAsMind(account, mindKey, c)
    step('allowedSwap', { sell: built.quote.sell, buy: built.quote.buy, minimum: built.minOut.toString(), to: supplier, txHash: last, explorer: explorerTx(last!) })
  } else step('allowedSwap', { skipped: built.quote })

  // 6. rejected on chain: WETH is not whitelisted for transfer
  try {
    await executeAsMind(account, mindKey, { to: WETH, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [supplier, 1n] }) }, { simulation: 'skip' })
    step('rejectedCall', 'UNEXPECTED: it went through')
  } catch (e) {
    const err = e as BloxError
    step('rejectedCall', { target: WETH, kind: err.kind, reason: err.message, txHash: err.txHash ?? null, explorer: err.txHash ? explorerTx(err.txHash) : null })
  }

  // 7. allowed credit top-up through the Mind role: approve USDC to Credits, then Credits.deposit for the owner
  const credits = chain.contracts?.credits
  if (credits) {
    const creditsAbi = parseAbi(['function deposit(address token, uint256 amount, address account) returns (uint256)', 'function balanceOf(address account) view returns (uint256)'])
    const before = await rpc().readContract({ address: credits, abi: creditsAbi, functionName: 'balanceOf', args: [owner.address] })
    const approveTx = await executeAsMind(account, mindKey, { to: usdc.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [credits, 50_000n] }) })
    const depositTx = await executeAsMind(account, mindKey, { to: credits, data: encodeFunctionData({ abi: creditsAbi, functionName: 'deposit', args: [usdc.address, 50_000n, owner.address] }) })
    const after = await rpc().readContract({ address: credits, abi: creditsAbi, functionName: 'balanceOf', args: [owner.address] })
    step('allowedTopUp', { amount: '0.05 USDC', credits, creditedTo: owner.address, approveTx, approveExplorer: explorerTx(approveTx), depositTx, explorer: explorerTx(depositTx), ownerCreditsBefore: before.toString(), ownerCreditsAfter: after.toString(), increase: (after - before).toString() })
    if (after - before !== 50_000n) throw new Error(`owner credits grew by ${after - before}, expected 50000`)
  } else step('allowedTopUp', { skipped: 'no Credits deployment for this chain' })

  // 8. review before settle: open a time-locked transfer, then the owner approves it by signature
  const reviewCall = { to: usdc.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [supplier, 20_000n] }) }
  const opened = await requestReview(account, reviewCall)
  step('reviewOpened', { amount: '0.02 USDC', txId: opened.txId, txHash: opened.txHash, explorer: explorerTx(opened.txHash) })
  const { unsigned } = await reviewDecisionToSign(account, owner.address, opened.txId, 'approve')
  const approved = await submitReviewDecision(account, unsigned, await signTyped(account, unsigned), 'approve')
  step('reviewApproved', { txHash: approved, explorer: explorerTx(approved) })

  // 9. review cancel: open a time-locked 0.01 USDC transfer, then the owner cancels it by signature
  const supplierBeforeCancel = await rpc().readContract({ address: usdc.address, abi: erc20Abi, functionName: 'balanceOf', args: [supplier] })
  const toCancel = await requestReview(account, { to: usdc.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [supplier, 10_000n] }) })
  step('reviewOpenedForCancel', { amount: '0.01 USDC', txId: toCancel.txId, txHash: toCancel.txHash, explorer: explorerTx(toCancel.txHash) })
  const cancelReq = await reviewDecisionToSign(account, owner.address, toCancel.txId, 'cancel')
  const canceled = await submitReviewDecision(account, cancelReq.unsigned, await signTyped(account, cancelReq.unsigned), 'cancel')
  const supplierAfterCancel = await rpc().readContract({ address: usdc.address, abi: erc20Abi, functionName: 'balanceOf', args: [supplier] })
  step('reviewCanceled', { txHash: canceled, explorer: explorerTx(canceled), supplierUsdcUnchanged: supplierAfterCancel === supplierBeforeCancel })

  const bal = await rpc().readContract({ address: usdc.address, abi: erc20Abi, functionName: 'balanceOf', args: [supplier] })
  step('supplierUsdc', bal.toString())
  const eurc = chain.stablecoinList.find((t) => t.symbol === 'EURC')
  if (eurc) step('supplierEurc', (await rpc().readContract({ address: eurc.address, abi: erc20Abi, functionName: 'balanceOf', args: [supplier] })).toString())

  mkdirSync(new URL('./out/', import.meta.url), { recursive: true })
  const file = new URL(`./out/bloxchain-demo-${Date.now()}.json`, import.meta.url)
  writeFileSync(file, JSON.stringify(log, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 2))
  console.log(`\nreceipts: ${file.pathname}`)
}

main().catch((e) => { console.error('demo failed:', (e as Error).message.split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 })
