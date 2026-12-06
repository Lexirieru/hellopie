// One-time: registers <label>.basetest.eth (Basenames testnet) on Base Sepolia for one year from the owner's EOA and
// writes its records in the same transaction through the L2 resolver: addr (ETH coin type and Base Sepolia's ENSIP-11
// coin type) = the owner, text `description` and `url`. Then reads them back from the L2 resolver, and from L1 Sepolia
// through the Universal Resolver (basetest.eth's L1Resolver answers with CCIP-Read).
// Addresses: chains/chains.json `basenames` (from github.com/base/basenames README, checked with cast code).
// Stops when the name is taken or costs more than MAX_PRICE_WEI (default 0.001 ETH).
// Usage (from apps/be): node --env-file=.env --import tsx scripts/basename-setup.ts [--label hellopie]
// Env: DEMO_OWNER_PRIVATE_KEY (a plain EOA with a little Base Sepolia ETH), optional MAX_PRICE_WEI. Never prints a key.
// Writes receipts to scripts/out/basename-setup-<timestamp>.json (gitignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createPublicClient, createWalletClient, encodeFunctionData, formatEther, http, namehash, parseAbi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { sepolia } from 'viem/chains'
import { normalize } from 'viem/ens'
import { chain, dataSuffix, explorerTx, rpc, viemChain } from '../src/chain.ts'

type Basenames = { parent: string; registry: Address; registrarController: Address; l2Resolver: Address; l1Resolver: Address; l1ChainId: number }
const all = JSON.parse(readFileSync(new URL('../../../chains/chains.json', import.meta.url), 'utf8'))
const b = all.chains[chain.key].basenames as Basenames | undefined
if (!b) throw new Error(`no basenames entry for ${chain.key} in chains/chains.json`)

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const label = arg('--label', 'hellopie')!
const name = `${label}.${b.parent}`
const node = namehash(name)
const ONE_YEAR = 31_557_600n
const MAX_PRICE = BigInt(process.env.MAX_PRICE_WEI ?? '1000000000000000')
const BASE_COIN_TYPE = 0x80000000n | BigInt(chain.chainId) // ENSIP-11
const owner = privateKeyToAccount((process.env.DEMO_OWNER_PRIVATE_KEY ?? '').trim() as Hex)
const wallet = createWalletClient({ account: owner, chain: viemChain, transport: http(chain.rpcUrl), ...(dataSuffix ? { dataSuffix } : {}) })
const description = 'HelloPie: AI agents (Minds) that pay from Bloxchain governed accounts on Base'
const url = 'https://github.com/Lexirieru/hellopie'

const controllerAbi = parseAbi([
  'struct RegisterRequest { string name; address owner; uint256 duration; address resolver; bytes[] data; bool reverseRecord; uint256[] coinTypes; uint256 signatureExpiry; bytes signature; }',
  'function available(string name) view returns (bool)',
  'function registerPrice(string name, uint256 duration) view returns (uint256)',
  'function register(RegisterRequest request) payable',
])
const resolverAbi = parseAbi([
  'function setText(bytes32 node, string key, string value)',
  'function text(bytes32 node, string key) view returns (string)',
])
const registryAbi = parseAbi(['function owner(bytes32 node) view returns (address)', 'function resolver(bytes32 node) view returns (address)'])

const out: Record<string, unknown> = { name, owner: owner.address, basenames: b, startedAt: new Date().toISOString() }
const note = (k: string, v: unknown) => { out[k] = v; console.log(`- ${k}:`, typeof v === 'string' ? v : JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) }

const owned = (await rpc().readContract({ address: b.registry, abi: registryAbi, functionName: 'owner', args: [node] })) as Address
if (owned.toLowerCase() !== owner.address.toLowerCase()) {
  if (!(await rpc().readContract({ address: b.registrarController, abi: controllerAbi, functionName: 'available', args: [label] }))) throw new Error(`${name} is taken (owner ${owned})`)
  const price = await rpc().readContract({ address: b.registrarController, abi: controllerAbi, functionName: 'registerPrice', args: [label, ONE_YEAR] })
  note('price', { wei: price, eth: formatEther(price), duration: '1 year' })
  if (price > MAX_PRICE) throw new Error(`${name} costs ${formatEther(price)} ETH, more than ${formatEther(MAX_PRICE)} ETH; stopping`)
  const data = [
    encodeFunctionData({ abi: parseAbi(['function setAddr(bytes32 node, address a)']), functionName: 'setAddr', args: [node, owner.address] }),
    encodeFunctionData({ abi: parseAbi(['function setAddr(bytes32 node, uint256 coinType, bytes a)']), functionName: 'setAddr', args: [node, BASE_COIN_TYPE, owner.address] }),
    encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [node, 'description', description] }),
    encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [node, 'url', url] }),
  ]
  const hash = await wallet.writeContract({
    address: b.registrarController, abi: controllerAbi, functionName: 'register', value: price,
    args: [{ name: label, owner: owner.address, duration: ONE_YEAR, resolver: b.l2Resolver, data, reverseRecord: false, coinTypes: [], signatureExpiry: 0n, signature: '0x' }],
  })
  const r = await rpc().waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(`register reverted: ${hash}`)
  note('register', { txHash: hash, explorer: explorerTx(hash), gasUsed: r.gasUsed })
} else note('register', { existing: true })

// Read back on Base Sepolia (L2 registry + resolver).
const resolver = (await rpc().readContract({ address: b.registry, abi: registryAbi, functionName: 'resolver', args: [node] })) as Address
note('l2', {
  owner: await rpc().readContract({ address: b.registry, abi: registryAbi, functionName: 'owner', args: [node] }),
  resolver,
  addr: await rpc().readContract({ address: resolver, abi: parseAbi(['function addr(bytes32 node) view returns (address)']), functionName: 'addr', args: [node] }),
  [`addr(${BASE_COIN_TYPE})`]: await rpc().readContract({ address: resolver, abi: parseAbi(['function addr(bytes32 node, uint256 coinType) view returns (bytes)']), functionName: 'addr', args: [node, BASE_COIN_TYPE] }),
  description: await rpc().readContract({ address: resolver, abi: resolverAbi, functionName: 'text', args: [node, 'description'] }),
  url: await rpc().readContract({ address: resolver, abi: resolverAbi, functionName: 'text', args: [node, 'url'] }),
})

// Read from L1 Sepolia: Universal Resolver -> basetest.eth's L1Resolver -> CCIP-Read gateway -> Base Sepolia.
const l1 = createPublicClient({ chain: sepolia, transport: http(chain.ens?.rpcUrl ?? 'https://ethereum-sepolia-rpc.publicnode.com') })
const ur = chain.ens?.universalResolver
try {
  const nm = normalize(name)
  note('l1', {
    resolver: await l1.getEnsResolver({ name: nm, ...(ur ? { universalResolverAddress: ur } : {}) }),
    addr: await l1.getEnsAddress({ name: nm, ...(ur ? { universalResolverAddress: ur } : {}) }),
    description: await l1.getEnsText({ name: nm, key: 'description', ...(ur ? { universalResolverAddress: ur } : {}) }),
    url: await l1.getEnsText({ name: nm, key: 'url', ...(ur ? { universalResolverAddress: ur } : {}) }),
  })
} catch (e) {
  note('l1', { failed: ((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split('\n')[0] })
}

mkdirSync(new URL('./out/', import.meta.url), { recursive: true })
const file = new URL(`./out/basename-setup-${Date.now()}.json`, import.meta.url)
writeFileSync(file, JSON.stringify(out, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 2))
console.log(`\nreceipts: ${file.pathname}`)
