"use client"

// The owner's side of a Mind's wallet, in the browser: a Bloxchain governed account (a BasicAccount cloned from
// Bloxchain's official BasicFactory) that the owner's own wallet owns. HelloPie's backend relayer is its broadcaster
// (it pays gas) and a recovery address the owner picks is set at mint. The Mind acts through a request-only role
// (HELLOPIE_MIND) limited on chain to a few contracts and functions; the daily caps are HelloPie backend checks.
//
// Every owner action here is the owner's wallet signing: the mint is one transaction (with the ERC-8021 tag), the
// account's configuration (guard, role, revoke) and payment reviews are EIP-712 signatures the backend relays.
import { decodeEventLog, getAddress, isAddress, parseAbi, type Address, type Hex, type Log } from "viem"
import type { Config } from "wagmi"
import { signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions"
import { walletApi, type SetupAnswer, type SetupKind, type TypedPayload, type WalletPlan } from "@/modules/wallet/api"

type Receipt = { logs: readonly Pick<Log, "address" | "data" | "topics">[] }

/** The two BasicFactory entries the app needs (from @bloxchain/contracts' BasicFactory ABI; no package for two lines). */
export const BASIC_FACTORY_ABI = parseAbi([
  "function cloneBlox(address initialOwner, address broadcaster, address recovery, uint256 timeLockPeriodSec) returns (address cloneAddress)",
  "event BloxCloned(address indexed original, address indexed clone, address indexed initialOwner)",
])

/** The new account's address from the mint receipt (the factory's `BloxCloned` log), or null. */
export function accountFromReceipt(receipt: Receipt, factory: string): Address | null {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== factory.toLowerCase()) continue
    try {
      const ev = decodeEventLog({ abi: BASIC_FACTORY_ABI, data: log.data, topics: log.topics as [Hex, ...Hex[]] })
      if (ev.eventName === "BloxCloned") return getAddress(ev.args.clone)
    } catch {
      // Another event of the factory.
    }
  }
  return null
}

/** Why a recovery address can't be used, or null when it can: an address, not the owner and not HelloPie's relayer. */
export function recoveryProblem(recovery: string, owner: string | undefined, broadcaster: string | undefined): string | null {
  const r = recovery.trim()
  if (!r) return "Enter a recovery address."
  if (!isAddress(r)) return "That is not an EVM address."
  if (owner && r.toLowerCase() === owner.toLowerCase()) return "Use a different address from the wallet you signed in with."
  if (broadcaster && r.toLowerCase() === broadcaster.toLowerCase()) return "That is HelloPie's relayer; pick an address you control."
  return null
}

/**
 * Typed data as the backend sends it, ready for `signTypedData`: bigints come as "123n" strings (its JSON form) and
 * become bigints again; `EIP712Domain` is dropped from `types` (viem builds the domain type itself).
 */
export function reviveTypedData(td: TypedPayload) {
  const revived = JSON.parse(JSON.stringify(td), (_k, v) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v)) as TypedPayload
  const types = Object.fromEntries(Object.entries(revived.types).filter(([k]) => k !== "EIP712Domain"))
  return { domain: revived.domain, types, primaryType: revived.primaryType, message: revived.message }
}

/** The owner's signature over a backend payload (one wallet prompt). */
export async function signTypedPayload(config: Config, account: Address, td: TypedPayload): Promise<Hex> {
  const t = reviveTypedData(td)
  // The shape is the backend's, known only at run time: viem checks it when it hashes.
  const params = { account, domain: t.domain, types: t.types, primaryType: t.primaryType, message: t.message } as unknown as Parameters<typeof signTypedData>[1]
  return signTypedData(config, params)
}

/**
 * Mints the owner's governed account from the owner's wallet: `BasicFactory.cloneBlox(owner, broadcaster, recovery,
 * timeLock)`, with the gas limit the backend gives (Bloxchain's mint needs more than an eth_call default) and the
 * attribution suffix. Returns the account address read from the receipt.
 */
export async function mintAccount(config: Config, input: { owner: Address; plan: WalletPlan; recovery: Address; dataSuffix?: Hex }) {
  const { plan } = input
  const hash = await writeContract(config, {
    address: plan.mint.factory as Address,
    abi: BASIC_FACTORY_ABI,
    functionName: "cloneBlox",
    args: [input.owner, plan.mint.broadcaster as Address, input.recovery, BigInt(plan.mint.timeLockPeriodSec)],
    account: input.owner,
    gas: BigInt(plan.mint.sendGasLimit),
    dataSuffix: input.dataSuffix,
  })
  const receipt = await waitForTransactionReceipt(config, { hash })
  if (receipt.status !== "success") throw new Error("The account could not be created on chain. Nothing was set up.")
  const account = accountFromReceipt(receipt, plan.mint.factory)
  if (!account) throw new Error("The mint went through but its receipt names no account. Paste the account address under \"Use an account I made\".")
  return { account, txHash: hash }
}

/**
 * Asks the backend for the next configuration step and has the owner sign it, until the account is done: the guard
 * batch (whitelist the contracts and functions), then the role batch (give the Mind's key HELLOPIE_MIND). `stopAt`
 * returns before signing a step of that kind (the dialog shows the limits before the role is signed).
 */
export async function runSetup(
  config: Config,
  input: { mindId: string; owner: Address; account: string; onStep?: (kind: SetupKind, phase: "sign" | "send") => void; stopAt?: SetupKind },
): Promise<SetupAnswer> {
  let answer = await walletApi.setup(input.mindId, input.account)
  for (let i = 0; i < 4 && !answer.done; i++) {
    const { step } = answer
    if (input.stopAt === step.kind) return answer
    input.onStep?.(step.kind, "sign")
    const signature = await signTypedPayload(config, input.owner, step.typedData)
    input.onStep?.(step.kind, "send")
    answer = (await walletApi.submitSetup(input.mindId, signature)).next
  }
  return answer
}

/** Removes the Mind's key from its role (one signature). */
export async function revokeMindRole(config: Config, input: { mindId: string; owner: Address }) {
  const step = await walletApi.revoke(input.mindId)
  const signature = await signTypedPayload(config, input.owner, step.typedData)
  return walletApi.submitRevoke(input.mindId, signature)
}

/** Approves or cancels a payment waiting for review (one signature); approving settles it on chain. */
export async function decidePayment(config: Config, input: { mindId: string; owner: Address; paymentId: string; decision: "approve" | "cancel" }) {
  const { typedData } = await walletApi.review(input.mindId, input.paymentId, input.decision)
  const signature = await signTypedPayload(config, input.owner, typedData)
  return walletApi.submitReview(input.mindId, input.paymentId, input.decision, signature)
}

// ---------------------------------------------------------------- ERC-8004 identity

/** The registry entries the app calls (ERC-8004 IdentityRegistry; `register(string)` is in Base Sepolia's registry). */
export const IDENTITY_REGISTRY_ABI = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
])

function base64Utf8(text: string): string {
  let bin = ""
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** The agent's registration file as a data URI (no hosting needed). */
export function agentUri(input: { mindName: string; chainId: number; chainName: string; account: string | null; web: string }): string {
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `${input.mindName} (HelloPie)`,
    description: `A HelloPie Mind. It pays in stablecoins on ${input.chainName} from its owner's Bloxchain governed account; every payment waits for its owner's approval.`,
    services: [
      { name: "web", endpoint: input.web },
      ...(input.account ? [{ name: "agentWallet", endpoint: `eip155:${input.chainId}:${input.account}` }] : []),
    ],
  }
  return `data:application/json;base64,${base64Utf8(JSON.stringify(file))}`
}

/** The agent id minted to `owner` in this receipt (the registry's ERC-721 Transfer from zero), or null. */
export function agentIdFromReceipt(receipt: Receipt, registry: string, owner: string): string | null {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== registry.toLowerCase()) continue
    try {
      const ev = decodeEventLog({ abi: IDENTITY_REGISTRY_ABI, data: log.data, topics: log.topics as [Hex, ...Hex[]] })
      if (ev.eventName === "Transfer" && /^0x0+$/.test(ev.args.from) && ev.args.to.toLowerCase() === owner.toLowerCase()) return ev.args.tokenId.toString()
    } catch {
      // Another event.
    }
  }
  return null
}

/** Registers the Mind's ERC-8004 identity from the owner's wallet (the owner holds the NFT). One transaction. */
export async function registerAgent(config: Config, input: { owner: Address; registry: Address; uri: string; dataSuffix?: Hex }) {
  const hash = await writeContract(config, { address: input.registry, abi: IDENTITY_REGISTRY_ABI, functionName: "register", args: [input.uri], account: input.owner, dataSuffix: input.dataSuffix })
  const receipt = await waitForTransactionReceipt(config, { hash })
  if (receipt.status !== "success") throw new Error("The registration failed on chain.")
  const agentId = agentIdFromReceipt(receipt, input.registry, input.owner)
  if (!agentId) throw new Error("The registration went through but its receipt names no agent id.")
  return { agentId, txHash: hash }
}
