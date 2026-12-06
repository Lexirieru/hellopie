// One-time: registers the parent name (chains.json `ens.parent`, e.g. hellopie.eth) on ENSv2 Sepolia for one year and
// writes its subname registry and resolver into chains/chains.json (`ens.parentRegistry`, `ens.parentResolver`).
// Pays with Sepolia's MockUSDC (anyone can mint it). Commit, wait 61 s, register.
// Usage (from apps/be): node --env-file=.env --import tsx scripts/ens-setup.ts
// Env: ENS_OWNER_PRIVATE_KEY (a plain EOA with a little Sepolia ETH). Never prints a key.
import { readFileSync, writeFileSync } from 'node:fs'
import { createWalletClient, encodeFunctionData, http, keccak256, namehash, parseAbi, stringToHex, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { chain } from '../src/chain.ts'
import { ALL_ROLES, deployProxy, dns, ensRpc, registryAbi, resolverAbi, saltOf } from '../src/ens.ts'

const e = chain.ens!
const owner = privateKeyToAccount((process.env.ENS_OWNER_PRIVATE_KEY ?? '').trim() as Hex)
const wallet = createWalletClient({ account: owner, chain: { ...(await import('viem/chains')).sepolia, rpcUrls: { default: { http: [e.rpcUrl] } } }, transport: http() })
const label = e.parent.replace(/\.eth$/, '')
const DURATION = 31_536_000n
const registrarAbi = parseAbi([
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)',
  'function isAvailable(string label) view returns (bool)',
  'function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)',
])
const tokenAbi = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)'])
const ZERO32 = `0x${'00'.repeat(32)}` as Hex

async function tx(req: Parameters<typeof wallet.writeContract>[0]) {
  const hash = await wallet.writeContract(req)
  const r = await ensRpc().waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(`${String(req.functionName)} reverted: ${hash}`)
  console.log(`- ${String(req.functionName)}: ${hash}`)
  return r
}

if (!(await ensRpc().readContract({ address: e.ethRegistrar, abi: registrarAbi, functionName: 'isAvailable', args: [label] }))) throw new Error(`${e.parent} is not available`)
const [base, premium] = await ensRpc().readContract({ address: e.ethRegistrar, abi: registrarAbi, functionName: 'getRegisterPrice', args: [label, DURATION, e.paymentToken] })
console.log(`price: ${base + premium} MockUSDC units for one year`)
await tx({ address: e.paymentToken, abi: tokenAbi, functionName: 'mint', args: [owner.address, (base + premium) * 2n] } as never)
await tx({ address: e.paymentToken, abi: tokenAbi, functionName: 'approve', args: [e.ethRegistrar, (base + premium) * 2n] } as never)

const resolver = await deployProxy(e.resolverImpl, saltOf('OwnedResolver', owner.address),
  encodeFunctionData({ abi: resolverAbi, functionName: 'initialize', args: [[{ account: owner.address, roleBitmap: ALL_ROLES }], [
    encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns(e.parent), 'description', 'HelloPie: AI agents (Minds) that pay from Bloxchain governed accounts on Base'] }),
    encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns(e.parent), 'url', 'https://github.com/Lexirieru/hellopie'] }),
  ]] }))
console.log(`- parent resolver: ${resolver.address} (${resolver.txHash})`)
const registry = await deployProxy(e.userRegistryImpl, saltOf('UserRegistry', namehash(e.parent)),
  encodeFunctionData({ abi: registryAbi, functionName: 'initialize', args: [[{ account: owner.address, roleBitmap: ALL_ROLES }]] }))
console.log(`- parent registry: ${registry.address} (${registry.txHash})`)

const secret = keccak256(stringToHex(`hellopie-${Date.now()}-${Math.random()}`))
const commitment = await ensRpc().readContract({ address: e.ethRegistrar, abi: registrarAbi, functionName: 'makeCommitment', args: [label, owner.address, secret, registry.address, resolver.address, DURATION, ZERO32] })
await tx({ address: e.ethRegistrar, abi: registrarAbi, functionName: 'commit', args: [commitment] } as never)
console.log('waiting 65 s (commit-reveal)…')
await new Promise((r) => setTimeout(r, 65_000))
await tx({ address: e.ethRegistrar, abi: registrarAbi, functionName: 'register', args: [label, owner.address, secret, registry.address, resolver.address, DURATION, e.paymentToken, ZERO32] } as never)

const path = new URL('../../../chains/chains.json', import.meta.url)
const all = JSON.parse(readFileSync(path, 'utf8'))
all.chains[chain.key].ens.parentRegistry = registry.address
all.chains[chain.key].ens.parentResolver = resolver.address
writeFileSync(path, `${JSON.stringify(all, null, 2)}\n`)
console.log(`registered ${e.parent}; chains.json updated`)
