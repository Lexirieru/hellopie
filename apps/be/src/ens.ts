// ENS names for Minds (ENSv2 on Ethereum Sepolia; the money stays on Base).
//
// Layout: `<mind>.<owner>.hellopie.eth`, e.g. `payments.alice.hellopie.eth`.
//   hellopie.eth        registered once by HelloPie (scripts/ens-setup.ts); its subname registry is `ens.parentRegistry`.
//   <owner>.hellopie.eth one per HelloPie user, with its own subname registry (each ENSv2 level needs one).
//   <mind>.<owner>…      one per Mind, with its OWN resolver. Enhanced Access Control in ENSv2 is per resolver, so a
//                        resolver per Mind is what lets the Mind's key edit its own text records and nothing else.
//
// Records (draft agent ENSIPs, checked against the ensips repo on 6 Dec 2026; key formats may still change):
//   class = Agent (ENSIP-27), agent-context (ENSIP-26), agent-endpoint[web|mcp] (ENSIP-26),
//   agent-registration[<ERC-7930 registry>][<agentId>] = 1 (ENSIP-25, the ERC-8004 link),
//   addr on Base Sepolia (ENSIP-11 coin type) = the governed account the Mind operates, data accounts[84532] (ENSIP-28,
//   written without its consent proof, so readers treat it as unverified), data payment-preference (ENSIP-31).
import {
  createPublicClient, createWalletClient, encodeAbiParameters, encodeFunctionData, http, keccak256, namehash, parseAbi,
  parseEventLogs, stringToHex, toHex, zeroAddress, concat, type Address, type Hex,
} from 'viem'
import { sepolia } from 'viem/chains'
import { normalize, packetToBytes } from 'viem/ens'
import { privateKeyToAccount } from 'viem/accounts'
import { chain } from './chain.ts'
import { config } from './config.ts'
import { query } from './db.ts'
import { HttpError, UPSTREAM_ERROR } from './http.ts'

const ens = () => {
  if (!chain.ens) throw new HttpError(503, 'ens_not_configured')
  return chain.ens
}

const sepoliaChain = () => ({ ...sepolia, rpcUrls: { default: { http: [process.env.ENS_RPC_URL || ens().rpcUrl] } } })
let pub: ReturnType<typeof createPublicClient> | undefined
export const ensRpc = () => (pub ??= createPublicClient({ chain: sepoliaChain(), transport: http() }))
export const setEnsRpc = (c: ReturnType<typeof createPublicClient>) => { pub = c }

function ensWallet() {
  if (!config.ensOwnerKey) throw new HttpError(503, 'ens_owner_not_configured')
  const account = privateKeyToAccount(config.ensOwnerKey as Hex)
  return { account, wallet: createWalletClient({ account, chain: sepoliaChain(), transport: http() }) }
}

export const factoryAbi = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data)',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
])
export const resolverAbi = parseAbi([
  'function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)',
  'function setText(bytes name, string key, string value)',
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function setData(bytes name, string key, bytes value)',
  'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
  'function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)',
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)',
])
export const registryAbi = parseAbi([
  'function initialize((address account, uint256 roleBitmap)[] grants)',
  'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)',
  'function getSubregistry(string label) view returns (address)',
  'function getResolver(string label) view returns (address)',
  'function getExpiry(uint256 anyId) view returns (uint64)',
])

export const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n
export const ROLE = { SET_ADDRESS: 1n << 0n, SET_TEXT: 1n << 4n, SET_DATA: 1n << 24n }
const R = { SET_SUBREGISTRY: 1n << 20n, SET_RESOLVER: 1n << 24n, RENEW: 1n << 16n, CAN_TRANSFER_ADMIN: (1n << 28n) << 128n }
export const SUBNAME_TOKEN_ROLES = R.SET_SUBREGISTRY | (R.SET_SUBREGISTRY << 128n) | R.SET_RESOLVER | (R.SET_RESOLVER << 128n) | R.RENEW | R.CAN_TRANSFER_ADMIN

export const dns = (n: string) => toHex(packetToBytes(n))
export const coinTypeForChain = (chainId: number) => BigInt((0x80000000 | chainId) >>> 0) // ENSIP-11
/** ERC-7930 interoperable address (EVM): version 0001, chain type 0000, chain ref, address. */
export function erc7930(chainId: number, addr?: Address): Hex {
  let ref = chainId.toString(16)
  if (ref.length % 2) ref = `0${ref}`
  const refLen = (ref.length / 2).toString(16).padStart(2, '0')
  return `0x00010000${refLen}${ref}${addr ? `14${addr.slice(2).toLowerCase()}` : '00'}` as Hex
}
export const saltOf = (tag: string, x: Hex) => BigInt(keccak256(encodeAbiParameters(
  [{ type: 'bytes32' }, { type: x.length === 42 ? 'address' : 'bytes32' }, { type: 'uint256' }], [keccak256(stringToHex(tag)), x, 0n])))

export const agentRegistrationKey = (agentId: string) =>
  chain.erc8004 ? `agent-registration[${erc7930(chain.chainId, chain.erc8004.identityRegistry)}][${agentId}]` : null

async function send(req: Parameters<ReturnType<typeof ensWallet>['wallet']['writeContract']>[0]) {
  const { wallet } = ensWallet()
  const hash = await wallet.writeContract(req)
  const r = await ensRpc().waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(`ENS transaction ${String(req.functionName)} reverted (${hash})`)
  return r
}

export async function deployProxy(impl: Address, salt: bigint, data: Hex): Promise<{ address: Address; txHash: Hex }> {
  const r = await send({ address: ens().verifiableFactory, abi: factoryAbi, functionName: 'deployProxy', args: [impl, salt, data] } as never)
  const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: r.logs })
  return { address: log.args.proxyAddress, txHash: r.transactionHash }
}

// A label: lowercase letters, digits and hyphens (normalized by ENSIP-15 too), 3–32 characters.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/
export function labelOf(s: string): string {
  const l = normalize(s.trim().toLowerCase())
  if (!LABEL.test(l)) throw new HttpError(400, 'invalid_ens_label', { rule: '3–32 characters: a-z, 0-9 and inner hyphens' })
  return l
}

type MindEnsRow = { mind_id: string; name: string; resolver: string; owner_label: string; mind_label: string; tx_hash: string; created_at: Date }

export async function ensNameOf(mindId: string): Promise<string | null> {
  const [r] = await query<{ name: string }>('select name from mind_ens where mind_id = $1', [mindId]).catch(() => [])
  return r?.name ?? null
}

/** The Mind's ENS name and its live records (read through the Universal Resolver on Sepolia). */
export async function ensOf(mindId: string) {
  const [r] = await query<MindEnsRow>('select * from mind_ens where mind_id = $1', [mindId])
  if (!r || !chain.ens) return null
  const name = normalize(r.name)
  const read = (key: string) => ensRpc().getEnsText({ name, key, universalResolverAddress: ens().universalResolver }).catch(() => null)
  const [cls, web, mcp, account] = await Promise.all([
    read('class'), read('agent-endpoint[web]'), read('agent-endpoint[mcp]'),
    ensRpc().getEnsAddress({ name, coinType: coinTypeForChain(chain.chainId), universalResolverAddress: ens().universalResolver }).catch(() => null),
  ])
  return {
    name: r.name, chainId: ens().chainId, resolver: r.resolver, txHash: r.tx_hash,
    app: `${ens().app}/${r.name}`, explorer: `https://sepolia.etherscan.io/address/${r.resolver}`,
    records: { class: cls, 'agent-endpoint[web]': web, 'agent-endpoint[mcp]': mcp, [`addr(${chain.chainId})`]: account },
  }
}

/** Records written into a Mind's resolver (on creation in `initialize`, later one by one). */
export function mindRecordCalls(name: string, m: { mindName: string; webUrl: string; mcpUrl?: string | null; account?: Address | null; agentId?: string | null }): Hex[] {
  const n = dns(name)
  const calls: [string, readonly unknown[]][] = [
    ['setText', [n, 'class', 'Agent']],
    ['setText', [n, 'description', `${m.mindName}, a HelloPie Mind`]],
    ['setText', [n, 'agent-context', `# ${m.mindName}\nA HelloPie Mind. It pays in USDC and EURC on ${chain.name} from a Bloxchain governed account; every payment waits for its owner's approval.`]],
    ['setText', [n, 'agent-endpoint[web]', m.webUrl]],
  ]
  if (m.mcpUrl) calls.push(['setText', [n, 'agent-endpoint[mcp]', m.mcpUrl]])
  if (m.account) {
    calls.push(['setAddress', [n, coinTypeForChain(chain.chainId), m.account]])
    calls.push(['setData', [n, `accounts[${chain.chainId}]`, encodeAbiParameters([{ type: 'address' }], [m.account])]])
  }
  const pref = chain.stablecoinList.map((t) => erc7930(chain.chainId, t.address))
  if (pref.length) calls.push(['setData', [n, 'payment-preference', concat(pref)]])
  const regKey = m.agentId ? agentRegistrationKey(m.agentId) : null
  if (regKey) calls.push(['setText', [n, regKey, '1']])
  return calls.map(([functionName, args]) => encodeFunctionData({ abi: resolverAbi, functionName: functionName as 'setText', args: args as never }))
}

async function ownerRegistry(userId: string, ownerLabel: string, parentRegistry: Address, expiry: bigint): Promise<Address> {
  const [have] = await query<{ registry: string }>('select registry from ens_owner_names where user_id = $1', [userId])
  if (have) return have.registry as Address
  const taken = await ensRpc().readContract({ address: parentRegistry, abi: registryAbi, functionName: 'getSubregistry', args: [ownerLabel] }).catch(() => zeroAddress)
  if (taken !== zeroAddress) throw new HttpError(409, 'ens_label_taken', { label: ownerLabel })
  const { account } = ensWallet()
  const name = `${ownerLabel}.${ens().parent}`
  const registry = await deployProxy(ens().userRegistryImpl, saltOf('UserRegistry', namehash(name)),
    encodeFunctionData({ abi: registryAbi, functionName: 'initialize', args: [[{ account: account.address, roleBitmap: ALL_ROLES }]] }))
  await send({ address: parentRegistry, abi: registryAbi, functionName: 'register', args: [ownerLabel, account.address, registry.address, zeroAddress, SUBNAME_TOKEN_ROLES, expiry] } as never)
  await query('insert into ens_owner_names (user_id, label, registry) values ($1, $2, $3)', [userId, ownerLabel, registry.address.toLowerCase()])
  return registry.address
}

/**
 * Creates `<mind>.<owner>.hellopie.eth` for a Mind: the owner's level (once per user), the Mind's own resolver with its
 * records written in `initialize`, then the subname. Grants: HelloPie's ENS key and the owner's wallet hold every role on
 * the resolver; the Mind's key holds only SET_TEXT on it (Enhanced Access Control: it can update its own text records,
 * and nothing on any other name).
 */
export async function createMindName(mindId: string, userId: string, input: { ownerLabel: string; mindLabel: string; mindName: string; owner: Address | null; mindKey: Address | null; account: Address | null; agentId: string | null }) {
  const e = ens()
  if (!e.parentRegistry) throw new HttpError(503, 'ens_parent_not_registered')
  if (await ensNameOf(mindId)) throw new HttpError(409, 'ens_name_exists')
  const ownerLabel = labelOf(input.ownerLabel)
  const mindLabel = labelOf(input.mindLabel)
  const [mine] = await query<{ label: string }>('select label from ens_owner_names where user_id = $1', [userId])
  if (mine && mine.label !== ownerLabel) throw new HttpError(409, 'ens_owner_label_fixed', { label: mine.label })
  const { account } = ensWallet()
  try {
    const expiry = await ensRpc().readContract({ address: e.ethRegistry, abi: registryAbi, functionName: 'getExpiry', args: [BigInt(keccak256(stringToHex(e.parent.replace(/\.eth$/, ''))))] })
    const registry = await ownerRegistry(userId, ownerLabel, e.parentRegistry, expiry)
    const taken = await ensRpc().readContract({ address: registry, abi: registryAbi, functionName: 'getResolver', args: [mindLabel] }).catch(() => zeroAddress)
    if (taken !== zeroAddress) throw new HttpError(409, 'ens_label_taken', { label: mindLabel })
    const name = `${mindLabel}.${ownerLabel}.${e.parent}`
    const webUrl = `${(process.env.FE_ORIGIN ?? 'http://localhost:3000').split(',')[0].trim()}/minds/${mindId}`
    // No MCP endpoint is served yet (no `/minds/{id}/mcp` route in the backend or the engine), so MCP_BASE_URL stays
    // unset and agent-endpoint[mcp] is not written: an empty record is honest, a URL that does not answer MCP is not.
    const mcpUrl = process.env.MCP_BASE_URL ? `${process.env.MCP_BASE_URL.replace(/\/$/, '')}/minds/${mindId}/mcp` : null
    const grants = [{ account: account.address, roleBitmap: ALL_ROLES }]
    if (input.owner && input.owner.toLowerCase() !== account.address.toLowerCase()) grants.push({ account: input.owner, roleBitmap: ALL_ROLES })
    if (input.mindKey) grants.push({ account: input.mindKey, roleBitmap: ROLE.SET_TEXT })
    const resolver = await deployProxy(e.resolverImpl, saltOf('OwnedResolver', keccak256(stringToHex(`${name}:${mindId}`)).slice(0, 42) as Hex),
      encodeFunctionData({ abi: resolverAbi, functionName: 'initialize', args: [grants, mindRecordCalls(name, { mindName: input.mindName, webUrl, mcpUrl, account: input.account, agentId: input.agentId })] }))
    const reg = await send({ address: registry, abi: registryAbi, functionName: 'register', args: [mindLabel, account.address, zeroAddress, resolver.address, SUBNAME_TOKEN_ROLES, expiry] } as never)
    await query('insert into mind_ens (mind_id, name, resolver, owner_label, mind_label, tx_hash) values ($1, $2, $3, $4, $5, $6)',
      [mindId, name, resolver.address.toLowerCase(), ownerLabel, mindLabel, reg.transactionHash])
    return ensOf(mindId)
  } catch (err) {
    if (err instanceof HttpError) throw err
    throw new HttpError(UPSTREAM_ERROR, 'ens_failed', { reason: (err as Error).message.split('\n')[0].slice(0, 300) })
  }
}

/** Keeps the records in step after the wallet or the ERC-8004 id changes (HelloPie's key is admin on the resolver). */
export async function refreshMindRecords(mindId: string, m: { mindName: string; account: Address | null; agentId: string | null }) {
  const [r] = await query<MindEnsRow>('select * from mind_ens where mind_id = $1', [mindId])
  if (!r) return null
  const webUrl = `${(process.env.FE_ORIGIN ?? 'http://localhost:3000').split(',')[0].trim()}/minds/${mindId}`
  const calls = mindRecordCalls(r.name, { mindName: m.mindName, webUrl, account: m.account, agentId: m.agentId })
  for (const data of calls) {
    const { wallet } = ensWallet()
    const hash = await wallet.sendTransaction({ to: r.resolver as Address, data })
    await ensRpc().waitForTransactionReceipt({ hash })
  }
  return ensOf(mindId)
}
