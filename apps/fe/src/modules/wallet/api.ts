import { api, isApiCode } from "@/lib/api"

// A Mind's wallet (a role on the owner's Bloxchain governed account), its payments and approvals, plus the owner's
// pay-as-you-go credits and each Mind's agent identities: docs/api-contract.md §7. The backend (apps/be/src/wallets.ts,
// payments.ts, identity.ts, ens.ts) is the source of truth for these shapes.

export type TokenAmount = { symbol: string; address?: string; decimals?: number; amount: string }

/** A daily cap. `spent`: what counts against it now (the last 24 h, the sum the backend checks); missing on older backends. */
export type SpendCap = { token: string | null; symbol: string; limit: string; period: string; spent?: string }

/** EIP-712 typed data from the backend for the owner's wallet to sign (bigints arrive as "123n"; see `signTypedPayload`). */
export type TypedPayload = { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }

export type ApiWallet = {
  /** The owner's Bloxchain governed account (a BasicAccount the owner's own wallet owns). */
  address: string
  chainId: number
  status: "pending" | "active"
  explorer: string
  /** Null when the chain could not be read just now. */
  native: TokenAmount | null
  balances: TokenAmount[] | null
  /** The Mind key's own small USDC float that pays x402 sellers (the governed account has no ERC-1271 signature). */
  x402Float?: { address: string; balances: TokenAmount[] } | null
  /**
   * What the Mind may do: its key holds the HELLOPIE_MIND role on the account. The contract allowlist is enforced on
   * chain; the daily caps and the review threshold are checked by HelloPie's backend before it broadcasts.
   * (`session` is the backend's field name, kept from the earlier wallet.)
   */
  session: {
    publicKey: string
    mindKey?: string
    expiresAt: string
    revoked: boolean
    /** Always false now (sessions don't expire); an old `true` reads as revoked. */
    expired: boolean
    grantTx: string | null
    allowedContracts: { to: string | null; signature: string | null; label: string | null }[]
    spendCaps: SpendCap[]
    /** Payments above this amount per token wait for the owner's approval (time-locked request on chain). */
    reviewOver?: Record<string, string>
    enforcedBy?: { whitelist: string; caps: string; review: string }
  }
}

/** The raw `GET …/wallet` answer: also a pending row (Mind key made, account not configured yet). */
type RawWallet = Omit<ApiWallet, "address" | "explorer"> & { address: string | null; explorer: string | null }

/** What the owner mints and what the Mind will get (`GET …/wallet/plan`). Cap limits are in token units. */
export type WalletPlan = {
  status: "pending" | "active"
  /** The account set on this Mind already (an interrupted setup resumes with it), or null. */
  account: string | null
  mindKey: string
  mint: { factory: string; implementation: string; sendGasLimit: string; broadcaster: string; timeLockPeriodSec: number; method: string }
  permissions: { caps: { token: string; symbol: string; limit: string; period: "day" }[]; reviewOver: Record<string, string> }
  whitelist: { target: string; label: string; function: string; selector: string; what: string }[]
}

export type SetupKind = "guard" | "role" | "revoke"
export type SetupStepPayload = { kind: SetupKind; typedData: TypedPayload }
export type SetupAnswer = { done: true; wallet: RawWallet } | { done: false; step: SetupStepPayload }

export type ApiApproval = {
  runId: string
  threadId: string
  toolCallId: string
  tool: string
  args: unknown
  requestedAt: string
}

export type PaymentStatus = "sent" | "failed" | "limit_exceeded" | "not_allowed" | "pending" | "pending_review" | "canceled"

/** One attempt to pay from the Mind's wallet (`GET …/wallet/payments`), newest first; x402 purchases included. */
export type ApiPayment = {
  paymentId: string
  to: string
  amount: string
  token: string
  status: PaymentStatus
  txHash?: string
  explorer?: string
  message?: string
  at: string
}

export type CapsBody = { caps?: { symbol: string; limit: string }[]; reviewOver?: Record<string, string> }

/**
 * The owner's guard test (`POST /minds/{id}/wallet/guard-test`): the Mind's role tried a call that is not whitelisted
 * (a 1 wei WETH transfer), broadcast without simulation, and the account reverted it on chain. `reason` is the error
 * the account reverted with (`TargetNotWhitelisted`). Nothing is stored as a payment. Once a minute per Mind (429).
 */
export type GuardTestResult = { txHash: string; explorer: string; reason: string; target: { address: string; label: string; function: string } }

/** The role card's line for a guard test: "Rejected on chain: TargetNotWhitelisted (WETH transfer)". */
export const guardTestLine = (r: Pick<GuardTestResult, "reason" | "target">) => `Rejected on chain: ${r.reason} (${r.target.label} ${r.target.function})`

const mindPath = (mindId: string, sub: string) => `/minds/${encodeURIComponent(mindId)}${sub}`

/** A configured, active account; anything else reads as "no wallet yet". */
const activeOnly = (w: RawWallet): ApiWallet | null => (w.status === "active" && w.address ? ({ ...w, address: w.address, explorer: w.explorer ?? "" } as ApiWallet) : null)

export const walletApi = {
  /** The Mind's wallet, or `null` when none is connected yet (404 `no_wallet`, or a setup not finished). */
  wallet: async (mindId: string) => {
    try {
      return activeOnly((await api<{ wallet: RawWallet }>(mindPath(mindId, "/wallet"))).wallet)
    } catch (err) {
      if (isApiCode(err, "no_wallet")) return null
      throw err
    }
  },
  /** Step 1: the Mind's key (made once) and what the owner mints on BasicFactory. */
  plan: async (mindId: string) => (await api<{ plan: WalletPlan }>(mindPath(mindId, "/wallet/plan"))).plan,
  /** Steps 3–4: the next configuration batch for the owner to sign (guard, then role), or done. */
  setup: (mindId: string, account: string) => api<SetupAnswer>(mindPath(mindId, "/wallet/setup"), { body: { account } }),
  submitSetup: (mindId: string, signature: string) =>
    api<{ submitted: { kind: SetupKind; txHash: string }; next: SetupAnswer }>(mindPath(mindId, "/wallet/setup/submit"), { body: { signature } }),
  /** The owner's guard test: a non-whitelisted call the account rejects on chain (owner only, once a minute). */
  guardTest: (mindId: string) => api<GuardTestResult>(mindPath(mindId, "/wallet/guard-test"), { method: "POST", body: {} }),
  /** Daily caps and the review threshold (decimal amounts). Backend checks, so no transaction. */
  setCaps: async (mindId: string, body: CapsBody) => activeOnly((await api<{ wallet: RawWallet }>(mindPath(mindId, "/wallet/caps"), { body })).wallet),
  /** Removing the Mind's key from its role: typed data the owner signs, then `submitRevoke`. */
  revoke: async (mindId: string) => (await api<{ step: SetupStepPayload }>(mindPath(mindId, "/wallet/revoke"), { method: "POST", body: {} })).step,
  submitRevoke: (mindId: string, signature: string) => api<{ txHash: string }>(mindPath(mindId, "/wallet/revoke/submit"), { body: { signature } }),
  /** Review before settle: what the owner signs to approve or cancel a payment waiting for review. */
  review: (mindId: string, paymentId: string, decision: "approve" | "cancel") =>
    api<{ decision: "approve" | "cancel"; typedData: TypedPayload }>(mindPath(mindId, `/wallet/payments/${encodeURIComponent(paymentId)}/${decision}`), { method: "POST", body: {} }),
  submitReview: async (mindId: string, paymentId: string, decision: "approve" | "cancel", signature: string) =>
    (await api<{ payment: { paymentId: string; status: PaymentStatus; txHash: string; explorer: string } }>(mindPath(mindId, `/wallet/payments/${encodeURIComponent(paymentId)}/${decision}/submit`), { body: { signature } })).payment,
  approvals: async (mindId: string) =>
    (await api<{ approvals: ApiApproval[] }>(mindPath(mindId, "/approvals"))).approvals,
  payments: async (mindId: string, limit = 20) =>
    (await api<{ payments: ApiPayment[] }>(mindPath(mindId, `/wallet/payments?limit=${limit}`))).payments,
}

// ---------------------------------------------------------------- credits (pay as you go)

export type ApiCredits = {
  account: string
  contract: string
  balanceUsd: string
  balanceMicro: string
  pendingUsd: string
  dailyCapUsd: string
  ownDailyCap: boolean
  remainingTodayUsd: string
  maxChargePerCallUsd: string
  markupPercent: number
  minRunUsd: string
  tokens: { symbol: string; address: string; decimals: number }[]
}

export type ApiCreditHistory = {
  topups: { token: string; amount: string; creditsUsd: string; source: "deposit" | "x402"; txHash: string; explorer: string; at: string }[]
  charges: { runId: string; mindId: string | null; model: string | null; usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number } | null; providerCostUsd: number; chargedUsd: string; status: "pending" | "charged" | "failed" | "skipped"; free?: boolean; txHash?: string; explorer?: string; at: string }[]
}

export const creditsApi = {
  /** Null for a try-out (it runs on HelloPie's own credit). */
  get: async () => (await api<{ credits: ApiCredits | null }>("/credits")).credits,
  /** Credits (null when the chain can't be read) and the free prompts left before credits are needed. */
  status: () => api<{ credits: ApiCredits | null; freePromptsLeft: number; freePrompts: number }>("/credits"),
  history: (limit = 30) => api<ApiCreditHistory>(`/credits/history?limit=${limit}`),
  /** After a Credits.deposit lands: the backend reads the receipt and records it. */
  recordTopup: async (txHash: string) =>
    (await api<{ topup: { txHash: string; explorer: string; token: string; amount: string; creditsUsd: string } }>("/credits/topups", { body: { txHash } })).topup,
}

// ---------------------------------------------------------------- agent identities

export type ApiEns = {
  name: string
  chainId: number
  resolver: string
  txHash: string
  /** The ENS app's page for the name. */
  app: string
  explorer: string
  records: Record<string, string | null>
}

export type ApiIdentity = {
  chainId: number
  erc8004: { agentId: string; registry: string | null; txHash: string | null; url: string | null } | null
  /** The Mind's ENS subname (e.g. payments.alice.hellopie.eth on Ethereum Sepolia), or null. */
  ens: ApiEns | null
}

export const identityApi = {
  get: async (mindId: string) => (await api<{ identity: ApiIdentity }>(mindPath(mindId, "/identity"))).identity,
  /** Records an ERC-8004 agent id the backend checks on chain (held by the owner or the Mind's account). */
  linkErc8004: async (mindId: string, body: { agentId: string; txHash?: string }) =>
    (await api<{ identity: ApiIdentity }>(mindPath(mindId, "/identity/erc8004"), { body })).identity,
  /** Creates `<mindLabel>.<ownerLabel>.<parent>`; the owner label is fixed after the first name. */
  createEns: async (mindId: string, body: { ownerLabel: string; mindLabel: string }) =>
    (await api<{ ens: ApiEns | null }>(mindPath(mindId, "/identity/ens"), { body })).ens,
}
