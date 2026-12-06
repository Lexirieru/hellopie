"use client"

// wagmi for the owner's own wallet (sign in, credit top-ups), built for whatever chain the backend runs on.
// Browser wallets that inject an EIP-1193 provider work (MetaMask, Rabby, Coinbase Wallet), and, when
// NEXT_PUBLIC_REOWN_PROJECT_ID is set, WalletConnect through Reown for phones and browsers without one
// (its QR modal; the app's own connect buttons stay, see src/lib/ownerWallet.ts).
import { useQuery } from "@tanstack/react-query"
import { createContext, useContext, useMemo, type ReactNode } from "react"
import { WagmiProvider, createConfig, http } from "wagmi"
import { injected, walletConnect } from "wagmi/connectors"
import { chainApi, viemChainOf, type ChainInfo } from "@/lib/chain"
import { reownProjectId } from "@/lib/ownerWallet"

const ChainContext = createContext<ChainInfo | null>(null)

/** The active chain, or null while it loads (or when the backend can't be reached). */
export const useChainInfo = () => useContext(ChainContext)

export function WalletProvider({ children }: { children: ReactNode }) {
  const { data: info, isError, refetch } = useQuery({ queryKey: ["chain"], queryFn: chainApi.get, staleTime: Infinity, retry: 2 })
  const config = useMemo(() => {
    if (!info) return null
    const chain = viemChainOf(info)
    // Made in the browser only (this provider renders nothing until the chain is read), so WalletConnect's metadata
    // can name this origin; the connector loads its provider lazily, on connect.
    const origin = typeof window !== "undefined" ? window.location.origin : "https://hellopie-fe.vercel.app"
    const connectors = reownProjectId
      ? [injected(), walletConnect({ projectId: reownProjectId, showQrModal: true, metadata: { name: "HelloPie", description: "Minds that ask before they pay.", url: origin, icons: [`${origin}/favicon.ico`] } })]
      : [injected()]
    return createConfig({ chains: [chain], connectors, transports: { [chain.id]: http(info.rpcUrl) }, ssr: true })
  }, [info])
  // Every screen can use wagmi hooks, so nothing renders until the chain is known.
  if (isError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-base font-medium">Can&apos;t reach HelloPie right now.</p>
        <p className="text-sm text-muted-foreground">Nothing was sent or charged. Check the status page, then try again.</p>
        <button type="button" className="text-sm underline" onClick={() => void refetch()}>Try again</button>
      </div>
    )
  }
  if (!config || !info) return <div className="min-h-dvh" aria-busy="true" />
  return (
    <WagmiProvider config={config}>
      <ChainContext.Provider value={info}>{children}</ChainContext.Provider>
    </WagmiProvider>
  )
}
