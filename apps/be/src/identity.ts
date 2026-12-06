// Each Mind's agent identities, owned by the Mind's owner:
//  - ERC-8004: the agent identity NFT, held by the Mind's governed account or by the owner (registered from the
//    wallet screen). The backend only records an id it has checked on chain:
//    the registry's ownerOf(agentId) must be the Mind's wallet or the owner's own address.
//  - ENS: a subname of the operator's ENS name per Mind (e.g. payments.alice.hellopie.eth on Ethereum Sepolia), whose
//    text records say what the Mind does, where to reach it over MCP, its ERC-8004 id and the account it operates
//    (src/ens.ts).
// The registries come from chains/chains.json, so another chain only needs its entry.
import { getAddress, parseAbi, type Address } from 'viem'
import { z } from 'zod'
import { chain, rpc } from './chain.ts'
import { ensOf } from './ens.ts'
import { query } from './db.ts'
import { HttpError } from './http.ts'

const ERC721 = parseAbi(['function ownerOf(uint256 tokenId) view returns (address)', 'function tokenURI(uint256 tokenId) view returns (string)'])

type Row = { erc8004_agent_id: string | null; erc8004_tx: string | null; updated_at: Date }

async function row(mindId: string): Promise<Row | null> {
  const [r] = await query<Row>('select erc8004_agent_id, erc8004_tx, updated_at from mind_identities where mind_id = $1', [mindId])
  return r ?? null
}

export async function getIdentity(mindId: string, _ownerAddress: string) {
  const now = await row(mindId)
  const erc = chain.erc8004
  return {
    chainId: chain.chainId,
    erc8004: now?.erc8004_agent_id
      ? { agentId: now.erc8004_agent_id, registry: erc?.identityRegistry ?? null, txHash: now.erc8004_tx, url: erc?.scanSlug ? `${erc.scan}/agents/${erc.scanSlug}/${now.erc8004_agent_id}` : erc ? `${chain.explorer}/nft/${erc.identityRegistry}/${now.erc8004_agent_id}` : null }
      : null,
    ens: await ensOf(mindId).catch(() => null),
  }
}

export const erc8004Schema = z.object({ agentId: z.string().regex(/^\d{1,78}$/), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() })

/** Records the Mind's ERC-8004 agent id after checking on chain who owns it. */
export async function linkErc8004(mindId: string, ownerAddress: string, walletAddress: string | null, body: z.infer<typeof erc8004Schema>) {
  if (!chain.erc8004) throw new HttpError(409, 'erc8004_not_on_this_chain')
  const holder = await rpc().readContract({ address: chain.erc8004.identityRegistry, abi: ERC721, functionName: 'ownerOf', args: [BigInt(body.agentId)] }).catch(() => null) as Address | null
  if (!holder) throw new HttpError(400, 'agent_not_found')
  const allowed = [ownerAddress, walletAddress].filter((a): a is string => !!a && a.startsWith('0x')).map((a) => a.toLowerCase())
  if (!allowed.includes(holder.toLowerCase())) throw new HttpError(400, 'agent_not_yours', { holder: getAddress(holder) })
  await query(
    `insert into mind_identities (mind_id, erc8004_agent_id, erc8004_tx) values ($1, $2, $3)
     on conflict (mind_id) do update set erc8004_agent_id = excluded.erc8004_agent_id, erc8004_tx = excluded.erc8004_tx, updated_at = now()`,
    [mindId, body.agentId, body.txHash ?? null])
}

/** What a Mind knows about itself, sent to the engine as `mind.identity` on owner chat runs, so it can answer "what's my
 *  ENS name?" or "what's your wallet?". Only fields that exist are set; null when the Mind has none of them (the config
 *  then stays as it was). `chainId` is the chain of the account and the ERC-8004 id; the ENS name lives on Ethereum Sepolia. */
export type MindIdentity = { ensName?: string; agentId?: string; account?: Address; chainId: number }
export async function mindIdentity(mindId: string): Promise<MindIdentity | null> {
  const [r] = await query<{ ens: string | null; agent_id: string | null; account: string | null }>(
    `select (select name from mind_ens where mind_id = $1) as ens,
            (select erc8004_agent_id from mind_identities where mind_id = $1) as agent_id,
            (select address from mind_agent_wallets where mind_id = $1 and chain_id = $2 and status = 'active' and revoked_at is null) as account`,
    [mindId, chain.chainId])
  if (!r || (!r.ens && !r.agent_id && !r.account)) return null
  return { ...(r.ens ? { ensName: r.ens } : {}), ...(r.agent_id ? { agentId: r.agent_id } : {}), ...(r.account ? { account: getAddress(r.account) } : {}), chainId: chain.chainId }
}
