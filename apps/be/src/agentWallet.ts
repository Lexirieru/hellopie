// The Mind's wallet behind one small interface, so the rest of the backend never depends on a wallet vendor.
// Production: a Bloxchain governed account (src/bloxchain.ts). The Mind's own key holds a request-only role on the
// owner's account; each call is signed by that key as a meta-transaction and broadcast by HelloPie's relayer, and the
// account checks on chain that the target and function are whitelisted for that role.
// Tests swap in a fake with setAgentWalletProvider. Another chain only needs an entry in chains/chains.json.
import { erc20Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BloxError, executeAsMind, holdsMindRole } from './bloxchain.ts'
import { chain, rpc } from './chain.ts'

export type AgentCall = { to: Address; data: Hex; value?: bigint }
export type ExecuteOutcome = { status: 'sent'; txHash: Hex } | { status: 'failed' | 'limit_exceeded' | 'not_allowed'; message: string; txHash?: Hex }
export type TokenBalance = { symbol: string; address: Address; decimals: number; raw: bigint }
/** What the backend holds for a Mind: the governed account it acts on, and the Mind's own key (its role's only wallet). */
export type StoredSession = { account: Address; privateKey: Hex }

export interface AgentWalletProvider {
  /** Balances of the chain's stablecoins plus the native coin. */
  balances(address: Address): Promise<{ native: bigint; tokens: TokenBalance[] }>
  /**
   * Sends calls from the governed account, one meta-transaction each, in order. Never throws for a refused or failed call: it says why.
   * `simulation: 'skip'` broadcasts without the pre-flight check, so a refused call lands on chain as a reverted transaction
   * (its hash comes back on the `not_allowed` outcome); only the owner's guard test uses it.
   */
  execute(session: StoredSession, calls: AgentCall[], opts?: { simulation?: 'strict' | 'skip' }): Promise<ExecuteOutcome>
  /**
   * Signs an x402 payment (EIP-3009 `transferWithAuthorization`) in the seller's protocol version. The governed account
   * cannot sign (it has no ERC-1271), so x402 is paid from the Mind key's own small USDC float, which the owner tops up
   * from the account with an ordinary governed transfer. The backend sends the request itself (SSRF checks stay in one place).
   */
  signX402(session: StoredSession, requirement: Record<string, unknown>, x402Version: 1 | 2): Promise<string>
  /** True when the account's HELLOPIE_MIND role holds this Mind key (granted and not revoked). */
  hasSessionKey(account: Address, mindAddress: Address): Promise<boolean>
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))

async function readBalances(address: Address) {
  const tokens = chain.stablecoinList
  const [native, ...raws] = await Promise.all([
    rpc().getBalance({ address }),
    ...tokens.map((t) => rpc().readContract({ address: t.address, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n)),
  ])
  return { native, tokens: tokens.map((t, i) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals, raw: raws[i] as bigint })) }
}

const b64 = (v: unknown) => Buffer.from(json(v)).toString('base64')
const randomNonce = () => `0x${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')}` as Hex

/** x402 "exact" scheme on EVM: an EIP-3009 authorization signed by the payer, wrapped as the seller's version expects. */
export async function signExactX402(privateKey: Hex, requirement: Record<string, unknown>, x402Version: 1 | 2): Promise<string> {
  const payer = privateKeyToAccount(privateKey)
  const asset = String(requirement.asset ?? '') as Address
  const token = chain.stablecoinList.find((t) => t.address.toLowerCase() === asset.toLowerCase())
  if (!token?.x402) throw new Error(`x402_unsupported_asset: ${asset} is not an x402 token on ${chain.name}`)
  const extra = (requirement.extra ?? {}) as { name?: string; version?: string }
  const now = Math.floor(Date.now() / 1000)
  const authorization = {
    from: payer.address,
    to: String(requirement.payTo) as Address,
    value: String(requirement.maxAmountRequired ?? requirement.amount ?? '0'),
    validAfter: String(now - 60),
    validBefore: String(now + Number(requirement.maxTimeoutSeconds ?? 300)),
    nonce: randomNonce(),
  }
  const signature = await payer.signTypedData({
    domain: { name: extra.name ?? token.x402.name, version: extra.version ?? token.x402.version, chainId: chain.chainId, verifyingContract: token.address },
    types: { TransferWithAuthorization: [
      { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
    ] },
    primaryType: 'TransferWithAuthorization',
    message: { ...authorization, value: BigInt(authorization.value), validAfter: BigInt(authorization.validAfter), validBefore: BigInt(authorization.validBefore) },
  })
  const payload = { signature, authorization }
  if (x402Version === 1) return b64({ x402Version: 1, scheme: requirement.scheme ?? 'exact', network: requirement.network, payload })
  const { resource, ...accepted } = requirement
  return b64({ x402Version: 2, ...(resource ? { resource } : {}), accepted, payload })
}

export const bloxchainProvider: AgentWalletProvider = {
  balances: readBalances,
  async execute(session, calls, opts = {}) {
    let last: Hex | undefined
    for (const c of calls) {
      if (c.value && c.value > 0n) return { status: 'not_allowed', message: 'the Mind cannot send the native coin', ...(last ? { txHash: last } : {}) }
      try {
        last = await executeAsMind(session.account, session.privateKey, { to: c.to, data: c.data }, opts)
      } catch (e) {
        const err = e instanceof BloxError ? e : new BloxError('failed', (e as Error).message.split('\n')[0].slice(0, 300))
        return { status: err.kind, message: err.message, ...(err.txHash ?? last ? { txHash: (err.txHash ?? last)! } : {}) }
      }
    }
    return last ? { status: 'sent', txHash: last } : { status: 'failed', message: 'nothing to send' }
  },
  async signX402(session, requirement, x402Version) {
    return signExactX402(session.privateKey, requirement, x402Version)
  },
  async hasSessionKey(account, mindAddress) {
    return holdsMindRole(account, mindAddress)
  },
}

let provider: AgentWalletProvider = bloxchainProvider
export const agentWallet = () => provider
export const setAgentWalletProvider = (p: AgentWalletProvider) => { provider = p }
export const describeOutcome = json
