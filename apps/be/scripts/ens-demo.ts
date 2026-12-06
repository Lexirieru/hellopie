// Proof of the Mind naming flow on ENSv2 Sepolia, with real transactions (no database):
//   1. <owner>.hellopie.eth with its own subname registry
//   2. <mind>.<owner>.hellopie.eth with its own resolver; records written in initialize (class, agent-context,
//      agent-endpoint[web], addr on Base Sepolia = the governed account, accounts[84532], payment-preference,
//      agent-registration[<ERC-8004 registry>][<id>] when an id is given)
//   3. Enhanced Access Control: the Mind's key holds only SET_TEXT on its own resolver. It updates its own
//      agent-endpoint[web]; the same key is refused on the parent's resolver (EACUnauthorizedAccountRoles).
//   4. Everything read back through the Universal Resolver with stock viem.
// Usage (from apps/be): node --env-file=.env --import tsx scripts/ens-demo.ts --account 0x… [--owner axel] [--mind payments] [--name Payments] [--agent-id 12]
// --name is the Mind's display name written to the `description` record; default: the --mind label capitalised.
// Env: ENS_OWNER_PRIVATE_KEY (owns hellopie.eth). The Mind key is generated here and gets a little Sepolia ETH for its
// one transaction. Writes receipts to scripts/out/ens-demo-<timestamp>.json. Never prints a key.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createWalletClient, encodeFunctionData, getAddress, http, keccak256, namehash, parseEther, stringToHex, zeroAddress, type Address, type Hex } from 'viem'
import { sepolia } from 'viem/chains'
import { normalize } from 'viem/ens'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { chain } from '../src/chain.ts'
import { ALL_ROLES, ROLE, SUBNAME_TOKEN_ROLES, agentRegistrationKey, coinTypeForChain, deployProxy, dns, ensRpc, mindRecordCalls, registryAbi, resolverAbi, saltOf } from '../src/ens.ts'

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const e = chain.ens!
if (!e.parentRegistry || !e.parentResolver) throw new Error('run scripts/ens-setup.ts first')
const account = getAddress(arg('--account') ?? '')
const ownerLabel = arg('--owner', 'axel')!
const mindLabel = arg('--mind', 'payments')!
const agentId = arg('--agent-id') ?? null
const mindName = arg('--name') ?? mindLabel.charAt(0).toUpperCase() + mindLabel.slice(1)
const opName = `${ownerLabel}.${e.parent}`
const name = `${mindLabel}.${opName}`
const sep = { ...sepolia, rpcUrls: { default: { http: [e.rpcUrl] } } }
const admin = privateKeyToAccount((process.env.ENS_OWNER_PRIVATE_KEY ?? '').trim() as Hex)
const adminWallet = createWalletClient({ account: admin, chain: sep, transport: http() })
const mindKey = generatePrivateKey()
const mind = privateKeyToAccount(mindKey)
const mindWallet = createWalletClient({ account: mind, chain: sep, transport: http() })
const out: Record<string, unknown> = { name, account, mindKey: mind.address, startedAt: new Date().toISOString() }
const note = (k: string, v: unknown) => { out[k] = v; console.log(`- ${k}:`, typeof v === 'string' ? v : JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) }

async function send(w: typeof adminWallet, req: Parameters<typeof adminWallet.writeContract>[0]) {
  const hash = await w.writeContract(req)
  const r = await ensRpc().waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(`${String(req.functionName)} reverted: ${hash}`)
  return hash
}

const expiry = await ensRpc().readContract({ address: e.ethRegistry, abi: registryAbi, functionName: 'getExpiry', args: [BigInt(keccak256(stringToHex(e.parent.replace(/\.eth$/, ''))))] })

// 1. owner level
let opRegistry = await ensRpc().readContract({ address: e.parentRegistry, abi: registryAbi, functionName: 'getSubregistry', args: [ownerLabel] }) as Address
if (opRegistry === zeroAddress) {
  const reg = await deployProxy(e.userRegistryImpl, saltOf('UserRegistry', namehash(opName)),
    encodeFunctionData({ abi: registryAbi, functionName: 'initialize', args: [[{ account: admin.address, roleBitmap: ALL_ROLES }]] }))
  opRegistry = reg.address
  const tx = await send(adminWallet, { address: e.parentRegistry, abi: registryAbi, functionName: 'register', args: [ownerLabel, admin.address, opRegistry, zeroAddress, SUBNAME_TOKEN_ROLES, expiry] } as never)
  note('ownerName', { name: opName, registry: opRegistry, deployTx: reg.txHash, registerTx: tx })
} else note('ownerName', { name: opName, registry: opRegistry, existing: true })

// 2. the Mind's own resolver with its records, then the subname
const records = mindRecordCalls(name, { mindName, webUrl: `https://hellopie.example/minds/${mindLabel}`, account, agentId })
const resolver = await deployProxy(e.resolverImpl, saltOf('OwnedResolver', keccak256(stringToHex(`${name}:${Date.now()}`)).slice(0, 42) as Hex),
  encodeFunctionData({ abi: resolverAbi, functionName: 'initialize', args: [[{ account: admin.address, roleBitmap: ALL_ROLES }, { account: mind.address, roleBitmap: ROLE.SET_TEXT }], records] }))
const regTx = await send(adminWallet, { address: opRegistry, abi: registryAbi, functionName: 'register', args: [mindLabel, admin.address, zeroAddress, resolver.address, SUBNAME_TOKEN_ROLES, expiry] } as never)
note('mindName', { name, resolver: resolver.address, deployTx: resolver.txHash, registerTx: regTx, app: `${e.app}/${name}` })

// 3. Enhanced Access Control: the Mind's key edits its own record, and is refused on the parent's resolver
const fund = await adminWallet.sendTransaction({ to: mind.address, value: parseEther('0.00005') })
await ensRpc().waitForTransactionReceipt({ hash: fund })
const selfEdit = await send(mindWallet, { address: resolver.address, abi: resolverAbi, functionName: 'setText', args: [dns(name), 'agent-endpoint[web]', `https://hellopie.example/minds/${mindLabel}?v=2`] } as never)
note('mindEditsOwnRecord', { key: 'agent-endpoint[web]', txHash: selfEdit })
try {
  await ensRpc().simulateContract({ account: mind, address: e.parentResolver, abi: resolverAbi, functionName: 'setText', args: [dns(e.parent), 'description', 'not yours'] })
  note('mindOnParent', 'UNEXPECTED: allowed')
} catch (err) {
  note('mindOnParent', { refused: true, reason: ((err as { shortMessage?: string }).shortMessage ?? (err as Error).message).split('\n')[0] })
}

// 4. read back through the Universal Resolver
const nm = normalize(name)
const text = (key: string) => ensRpc().getEnsText({ name: nm, key, universalResolverAddress: e.universalResolver })
const regKey = agentId ? agentRegistrationKey(agentId) : null
note('resolved', {
  class: await text('class'),
  'agent-endpoint[web]': await text('agent-endpoint[web]'),
  [`addr(${chain.chainId})`]: await ensRpc().getEnsAddress({ name: nm, coinType: coinTypeForChain(chain.chainId), universalResolverAddress: e.universalResolver }),
  ...(regKey ? { [regKey]: await text(regKey) } : {}),
})

mkdirSync(new URL('./out/', import.meta.url), { recursive: true })
const file = new URL(`./out/ens-demo-${Date.now()}.json`, import.meta.url)
writeFileSync(file, JSON.stringify(out, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 2))
console.log(`\nreceipts: ${file.pathname}`)
