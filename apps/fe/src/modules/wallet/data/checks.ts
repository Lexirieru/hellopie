// The plain checks on an approval card (design A1): read the payment against the role the owner granted the Mind on
// their governed account (`ApiWallet.session`: still active, the token's daily spend cap, the balance) before the owner
// answers. The daily caps are enforced by HelloPie's backend before it broadcasts (Bloxchain has no on-chain amount
// limits) and the contract allowlist by the account on chain; these checks don't replace either, they say in advance
// what will happen.

import { compareAmount, fromUnits, toUnits } from "@/lib/amount"
import { formatAmount } from "@/lib/format"
import type { ApiWallet, SpendCap } from "@/modules/wallet/api"

export type Check = { ok: boolean; text: string }

/** What the main button does: approve, or fix what would block it first. */
export type NextStep = "approve" | "change_limits" | "renew_session" | "fund"

export type ApprovalChecks = { checks: Check[]; next: NextStep }

type PaymentLike = { to: string; amount: string; token: string }

const DECIMALS = 6
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The session's daily cap for a token (by symbol or token address), if it has one. */
export function capFor(wallet: Pick<ApiWallet, "session">, token: string): SpendCap | undefined {
  return wallet.session.spendCaps.find((c) => same(c.symbol, token) || (c.token !== null && same(c.token, token)))
}

/**
 * Whether the Mind may still act from the wallet: its role is not revoked. Sessions no longer expire; an old
 * `expired` flag reads as revoked, like the backend (apps/be/src/approvals.ts).
 */
export function sessionActive(wallet: Pick<ApiWallet, "session">): boolean {
  return !(wallet.session.revoked || wallet.session.expired)
}

const PERIOD: Record<string, string> = { minute: "a minute", hour: "an hour", day: "a day", week: "a week", month: "a month", year: "a year" }
const capText = (cap: SpendCap) => `${formatAmount(cap.limit)} ${cap.symbol} ${PERIOD[cap.period || "day"] ?? `per ${cap.period}`}`

/**
 * The payment against what is left of the token's cap, the backend's math (`capRoom` in apps/be/src/approvals.ts, the
 * same sum `checkSpend` uses): over when spent + amount > limit; `left` is limit - spent, never below 0. `spent` is the
 * cap's own `spent` (the last 24 h, from `GET …/wallet`); for a wallet without it, the `fallbackSpent` given (the
 * day's sent payments, `spentToday`), else 0. Null when an amount isn't a plain decimal.
 */
export function capRoom(payment: Pick<PaymentLike, "amount">, cap: SpendCap, fallbackSpent?: string): { over: boolean; left: string } | null {
  const amount = toUnits(payment.amount, DECIMALS)
  const used = toUnits(cap.spent ?? fallbackSpent ?? "0", DECIMALS)
  const limit = toUnits(cap.limit, DECIMALS)
  if (amount === null || used === null || limit === null) return null
  return { over: used + amount > limit, left: limit > used ? fromUnits(limit - used, DECIMALS) : "0" }
}

/**
 * The checks in the backend's words (apps/be/src/approvals.ts, also on the Telegram card).
 * @param spentToday fallback for a wallet whose caps carry no `spent` yet (from `spentToday` in data/activity.ts).
 */
export function approvalChecks(payment: PaymentLike, wallet: ApiWallet | null, spentToday?: string): ApprovalChecks {
  const checks: Check[] = []
  let next: NextStep = "approve"
  if (!wallet) return { checks, next }

  if (!sessionActive(wallet)) {
    checks.push({ ok: false, text: "Session revoked: blocked until you grant a new one" })
    next = "renew_session"
  }

  const cap = capFor(wallet, payment.token)
  if (!cap) {
    checks.push({ ok: false, text: `The session has no spend limit for ${payment.token}: blocked even if you approve` })
    if (next === "approve") next = "change_limits"
  } else {
    const room = capRoom(payment, cap, spentToday)
    if (room) {
      checks.push(
        room.over
          ? { ok: false, text: `Over your ${capText(cap)} limit (${formatAmount(room.left)} left): blocked even if you approve` }
          : { ok: true, text: `Within your ${capText(cap)} limit (${formatAmount(room.left)} left; HelloPie checks the cap before sending, the allowlist is on chain)` }
      )
      if (room.over && next === "approve") next = "change_limits"
    }
  }

  const held = wallet.balances?.find((b) => same(b.symbol, payment.token))
  if (wallet.balances) {
    const amount = held?.amount ?? "0"
    const enough = compareAmount(amount, payment.amount)
    if (enough !== null) {
      const balance = `${formatAmount(amount)} ${payment.token}`
      checks.push(enough >= 0 ? { ok: true, text: `Enough balance: ${balance}` } : { ok: false, text: `Not enough balance: ${balance}` })
      // Approving can't go through: offer to add funds instead (#228, as apps/be/src/approvals.ts and Telegram do).
      if (enough < 0 && next === "approve") next = "fund"
    }
  }

  return { checks, next }
}

/**
 * Why a payment was refused, in plain words (the backend's `refusalReasons`). `limit_exceeded`: over a daily cap
 * (HelloPie's backend check); `not_allowed`: the Mind's role doesn't allow the call (revoked, or a token or contract
 * outside the account's allowlist, refused on chain).
 */
export function refusalReasons(payment: PaymentLike, status: "limit_exceeded" | "not_allowed", wallet: ApiWallet | null): string[] {
  if (status === "limit_exceeded") {
    const cap = wallet ? capFor(wallet, payment.token) : undefined
    if (!cap) return ["Over your daily spend limit"]
    // A refused payment is not counted in `spent`; what is left says how close the cap already was.
    const room = cap.spent !== undefined ? capRoom({ amount: "0" }, cap) : null
    return [room ? `Over your ${capText(cap)} limit (${formatAmount(room.left)} left)` : `Over your ${capText(cap)} spend limit`]
  }
  if (wallet && !sessionActive(wallet)) return ["The session was revoked"]
  if (wallet && !capFor(wallet, payment.token)) return [`The session does not allow ${payment.token}`]
  return ["The session does not allow this payment"]
}

/** The session's daily caps in one phrase ("10 USDC and 10 EURC"), or null without a wallet or caps. */
export function capsText(wallet: Pick<ApiWallet, "session"> | null | undefined): string | null {
  const caps = wallet?.session.spendCaps ?? []
  return caps.length ? caps.map((c) => `${formatAmount(c.limit)} ${c.symbol}`).join(" and ") : null
}
