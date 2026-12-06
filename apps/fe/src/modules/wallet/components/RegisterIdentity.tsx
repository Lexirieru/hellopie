"use client"

import { useQueryClient } from "@tanstack/react-query"
import { CheckIcon, WalletIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import type { Address, Hex } from "viem"
import { useBalance, useEstimateFeesPerGas } from "wagmi"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/elements/Spinner"
import { fromUnits } from "@/lib/amount"
import { useChainInfo } from "@/providers/WalletProvider"
import { useSession } from "@/modules/auth/hooks/useSession"
import { useOwnerWrite } from "@/modules/credits/components/TopUpPanel"
import { agentUri, registerAgent } from "@/modules/wallet/bloxchain"
import { identityApi } from "@/modules/wallet/api"
import { ownerWalletError } from "@/modules/wallet/data/ownerWalletError"

// What a registration may cost at most, in gas (the record is stored on chain: 3.49M gas was seen for an earlier
// registration with a larger file on Base Sepolia, 30 Nov 2026); only used to warn before the wallet would refuse.
const REGISTER_GAS = BigInt(3_500_000)

/**
 * Registers the Mind's ERC-8004 agent identity from the owner's own wallet (one transaction; the owner holds the
 * identity NFT, which the backend accepts), then records it with `POST …/identity/erc8004`, which checks the holder on
 * chain. Used after setup (in the connect dialog) and from Wallet's identity card.
 */
export function RegisterIdentity({ mindId, mindName, account, onDone }: { mindId: string; mindName: string; account: string | null; onDone?: () => void }) {
  const info = useChainInfo()
  const session = useSession().data
  const owner = useOwnerWrite()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const from = session?.address as Address | undefined
  const native = useBalance({ address: from, query: { enabled: Boolean(from), refetchInterval: 8000 } })
  const fees = useEstimateFeesPerGas()
  const maxFee = fees.data?.maxFeePerGas ?? fees.data?.gasPrice
  const cost = maxFee ? REGISTER_GAS * maxFee : null
  const short = Boolean(cost && native.data && native.data.value < cost)

  if (!info) return null
  const registry = info.erc8004?.identityRegistry

  const register = async () => {
    if (!registry) return
    setBusy(true)
    setError(null)
    try {
      const { config, account: me } = await owner()
      const web = typeof window !== "undefined" ? `${window.location.origin}/minds/${mindId}` : `/minds/${mindId}`
      const uri = agentUri({ mindName, chainId: info.chainId, chainName: info.name, account, web })
      const out = await registerAgent(config, { owner: me, registry, uri, dataSuffix: (info.attribution.dataSuffix ?? undefined) as Hex | undefined })
      await identityApi.linkErc8004(mindId, { agentId: out.agentId, txHash: out.txHash })
      await queryClient.invalidateQueries({ queryKey: ["minds", mindId, "identity"] })
      toast.success("Identity registered", { description: `${mindName} is agent ${out.agentId} in the ERC-8004 registry.` })
      onDone?.()
    } catch (err) {
      setError(`The registration did not go through: ${ownerWalletError(err, info.name) || "no reason given"}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted-foreground">
        The ERC-8004 registry lists {mindName} as an agent, held by the wallet you signed in with, so services can look it up. The record is stored on chain, so your wallet pays the network fee in {info.nativeSymbol}.
      </p>
      {!registry ? <p className="text-muted-foreground">The ERC-8004 registry is not set up on {info.name}.</p> : null}
      <ul className="flex flex-col gap-1.5">
        <li className="flex items-start gap-2">
          {native.data && !short ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />}
          <span>
            {info.nativeSymbol} for the fee{cost ? <>, up to <strong>{fromUnits(cost, 18).slice(0, 8)}</strong></> : null}. Held: <strong>{native.data ? fromUnits(native.data.value, 18).slice(0, 8) : "…"}</strong>
          </span>
        </li>
      </ul>
      {short ? (
        <p className="text-muted-foreground">Add a little {info.nativeSymbol} to the wallet you signed in with first.{info.faucet ? <> On {info.name} you can get test {info.nativeSymbol} from the <a className="underline" href={info.faucet} target="_blank" rel="noreferrer">faucet</a>.</> : null}</p>
      ) : null}
      {error ? <p className="text-danger">{error}</p> : null}
      <Button disabled={!registry || busy || short} onClick={() => void register()}>
        {busy ? <Spinner /> : <WalletIcon />} {busy ? "Confirm in your wallet" : short ? "Add funds first" : "Register with your wallet"}
      </Button>
    </div>
  )
}
