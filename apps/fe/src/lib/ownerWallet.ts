// Which connector opens the owner's own wallet. A browser wallet that injects an EIP-1193 provider (MetaMask, Rabby,
// Coinbase Wallet) comes first; without one (a phone browser, a desktop without an extension) WalletConnect through
// Reown shows its QR code / wallet list, when NEXT_PUBLIC_REOWN_PROJECT_ID is set. Nothing here touches `window` at
// import time, so server rendering is safe.
import type { Config, Connector } from "wagmi"
import { connect } from "wagmi/actions"

/** The Reown (WalletConnect) project id, public by design; empty turns WalletConnect off. */
export const reownProjectId = (process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "").trim()

export type OwnerConnector = "injected" | "walletConnect"

/** Whether the browser has an injected wallet (false on the server). */
export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && Boolean((window as { ethereum?: unknown }).ethereum)
}

/** The configured connector to use: the one asked for, else the injected wallet when there is one, else WalletConnect. */
export function ownerConnector(config: Config, prefer?: OwnerConnector): Connector | undefined {
  const injected = config.connectors.find((c) => c.type === "injected")
  const wc = config.connectors.find((c) => c.type === "walletConnect")
  if (prefer === "walletConnect" && wc) return wc
  if (prefer === "injected" && injected) return injected
  return hasInjectedWallet() || !wc ? injected : wc
}

/** Whether WalletConnect is offered (a project id is set). */
export const walletConnectEnabled = (config: Config) => config.connectors.some((c) => c.type === "walletConnect")

/** Connects the owner's wallet with the picked (or fallback) connector. */
export async function connectOwnerWallet(config: Config, prefer?: OwnerConnector) {
  const connector = ownerConnector(config, prefer)
  if (!connector) throw new Error("ConnectorNotFound")
  return connect(config, { connector })
}
