import { describe, expect, it } from "vitest"
import { compareAmount } from "@/lib/amount"
import type { ApiPayment, ApiWallet } from "@/modules/wallet/api"
import { spentToday } from "@/modules/wallet/data/activity"
import { approvalChecks, capFor, capsText, sessionActive } from "@/modules/wallet/data/checks"
import { answerOutcome } from "@/modules/chat/data/answer"
import { ApiError } from "@/lib/api"
import type { ToolStep } from "@/modules/runs/data/events"

const SHOP = "0x1111111111111111111111111111111111111111"

const wallet = (session: Partial<ApiWallet["session"]> = {}, balances: ApiWallet["balances"] = [{ symbol: "EURC", amount: "42" }, { symbol: "USDC", amount: "3" }]): ApiWallet => ({
  address: "0x9999999999999999999999999999999999999999",
  chainId: 84532,
  explorer: "https://base-sepolia.blockscout.com",
  status: "active",
  native: { symbol: "ETH", amount: "1" },
  balances,
  session: {
    publicKey: "0xkey",
    expiresAt: "2099-01-01T00:00:00Z",
    revoked: false,
    expired: false,
    grantTx: null,
    allowedContracts: [],
    spendCaps: [
      { token: "0xeurc", symbol: "EURC", limit: "10", period: "day" },
      { token: "0xusdc", symbol: "USDC", limit: "5", period: "day" },
    ],
    ...session,
  },
})

describe("compareAmount", () => {
  it("compares decimals exactly", () => {
    expect(compareAmount("2", "2.0")).toBe(0)
    expect(compareAmount("10", "9.999999")).toBe(1)
    expect(compareAmount("0.05", "0.5")).toBe(-1)
    expect(compareAmount("abc", "1")).toBeNull()
  })
})

describe("approvalChecks against the wallet session (A1.1)", () => {
  it("passes a payment inside the session's daily cap with enough balance", () => {
    const r = approvalChecks({ to: SHOP, amount: "1.8", token: "EURC" }, wallet())
    expect(r.next).toBe("approve")
    expect(r.checks).toEqual([
      { ok: true, text: "Within your 10.00 EURC a day limit (10.00 left; HelloPie checks the cap before sending, the allowlist is on chain)" },
      { ok: true, text: "Enough balance: 42.00 EURC" },
    ])
  })
  it("counts what was already sent today against the cap", () => {
    expect(approvalChecks({ to: SHOP, amount: "2", token: "EURC" }, wallet(), "8").next).toBe("approve")
    const over = approvalChecks({ to: SHOP, amount: "2.5", token: "EURC" }, wallet(), "8")
    expect(over.next).toBe("change_limits")
    expect(over.checks[0]).toEqual({ ok: false, text: "Over your 10.00 EURC a day limit (2.00 left): blocked even if you approve" })
  })
  it("finds the cap by symbol or token address, case-insensitively", () => {
    expect(capFor(wallet(), "usdc")?.limit).toBe("5")
    expect(capFor(wallet(), "0xEURC")?.symbol).toBe("EURC")
    expect(capFor(wallet(), "cUSD")).toBeUndefined()
  })
  it("blocks a token the session has no cap for", () => {
    const r = approvalChecks({ to: SHOP, amount: "1", token: "cUSD" }, wallet())
    expect(r.next).toBe("change_limits")
    expect(r.checks[0].ok).toBe(false)
  })
  it("asks for a new session first when it was revoked; an old `expired` flag reads as revoked, a past expiresAt does not", () => {
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, wallet({ revoked: true })).next).toBe("renew_session")
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, wallet({ expired: true })).checks[0]).toEqual({ ok: false, text: "Session revoked: blocked until you grant a new one" })
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, wallet({ expiresAt: "2020-01-01T00:00:00Z" })).next).toBe("approve")
    expect(sessionActive(wallet())).toBe(true)
  })
  it("reads the backend's last-24 h `spent` from the cap, over the day's payments", () => {
    const capped = wallet({ spendCaps: [{ token: "0xusdc", symbol: "USDC", limit: "1", period: "day", spent: "0" }] }, [{ symbol: "USDC", amount: "9" }])
    expect(approvalChecks({ to: SHOP, amount: "0.5", token: "USDC" }, capped, "1").checks[0]).toEqual({ ok: true, text: "Within your 1.00 USDC a day limit (1.00 left; HelloPie checks the cap before sending, the allowlist is on chain)" })
    const used = wallet({ spendCaps: [{ token: "0xusdc", symbol: "USDC", limit: "1", period: "day", spent: "0.75" }] }, [{ symbol: "USDC", amount: "9" }])
    const r = approvalChecks({ to: SHOP, amount: "0.5", token: "USDC" }, used)
    expect(r.next).toBe("change_limits")
    expect(r.checks[0]).toEqual({ ok: false, text: "Over your 1.00 USDC a day limit (0.25 left): blocked even if you approve" })
  })
  it("offers Add funds when the balance can't cover it (#228), after the cap", () => {
    const r = approvalChecks({ to: SHOP, amount: "4", token: "USDC" }, wallet())
    expect(r.next).toBe("fund")
    expect(r.checks.at(-1)).toEqual({ ok: false, text: "Not enough balance: 3.00 USDC" })
    // A token the wallet holds none of reads as 0.
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, wallet({}, [])).next).toBe("fund")
    // Over the cap comes first: fixing it is the first step.
    expect(approvalChecks({ to: SHOP, amount: "6", token: "USDC" }, wallet()).next).toBe("change_limits")
  })
  it("skips the balance check when balances could not be read, and everything without a wallet", () => {
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, wallet({}, null)).checks.map((c) => c.text)).toEqual(["Within your 10.00 EURC a day limit (10.00 left; HelloPie checks the cap before sending, the allowlist is on chain)"])
    expect(approvalChecks({ to: SHOP, amount: "1", token: "EURC" }, null)).toEqual({ checks: [], next: "approve" })
  })
  it("says the caps in one phrase", () => {
    expect(capsText(wallet())).toBe("10.00 EURC and 5.00 USDC")
    expect(capsText(null)).toBeNull()
  })
})

describe("spentToday (the session's daily caps count from 00:00 UTC)", () => {
  it("sums what was sent today, per token", () => {
    const now = new Date("2026-11-09T15:00:00Z")
    const pay = (status: ApiPayment["status"], amount: string, token: string, at: string): ApiPayment => ({ paymentId: at, to: SHOP, amount, token, status, at })
    const list = [
      pay("sent", "1.5", "EURC", "2026-11-09T10:00:00Z"),
      pay("sent", "2", "EURC", "2026-11-09T11:00:00Z"),
      pay("sent", "1", "USDC", "2026-11-09T11:00:00Z"),
      pay("sent", "9", "EURC", "2026-11-08T23:00:00Z"),
      pay("limit_exceeded", "25", "EURC", "2026-11-09T12:00:00Z"),
    ]
    expect(spentToday(list, now)).toEqual([
      { token: "EURC", total: "3.5", count: 2 },
      { token: "USDC", total: "1", count: 1 },
    ])
  })
})

describe("answerOutcome (A1.3 toast)", () => {
  const args = { to: SHOP, amount: "0.1", token: "EURC" }
  const answer = { runId: "r1", toolCallId: "c1", action: "approve" as const, tool: "send_payment", args }
  const view = (tools: ToolStep[]) => ({ runId: "r1", threadId: "t1", text: "", parts: [], tools, status: "finished" as const, verified: null, error: null, thinking: false, at: null, workMs: 0 })
  const run = (over: { view?: ReturnType<typeof view>; streaming?: boolean; failed?: unknown }) => ({ view: view([]), streaming: false, failed: null as unknown, ...over })
  const step = (status: ToolStep["status"], result?: unknown): ToolStep => ({ toolCallId: "c1", tool: "send_payment", status, args, result })

  it("says sending, then sent with the transaction and its explorer link", () => {
    expect(answerOutcome(answer, run({ streaming: true }))).toMatchObject({ kind: "sending", title: `Sending 0.10 EURC to 0x1111…1111` })
    const sent = answerOutcome(answer, run({ view: view([step("ok", { ...args, status: "sent", txHash: "0xtx9", explorer: "https://x/tx/0xtx9" })]) }))
    expect(sent).toMatchObject({ kind: "sent", title: `Sent 0.10 EURC to 0x1111…1111`, txHash: "0xtx9", explorer: "https://x/tx/0xtx9" })
  })
  it("says when the session's limits stopped it, with no transaction", () => {
    const blocked = answerOutcome(answer, run({ view: view([step("limit_exceeded")]) }))
    expect(blocked).toMatchObject({ kind: "blocked", detail: "Over the wallet session's daily spend limit. Nothing left the wallet." })
    expect(blocked.txHash).toBeUndefined()
    expect(answerOutcome(answer, run({ view: view([step("not_allowed")]) })).detail).toContain("does not allow it")
  })
  it("says when the answer never arrived", () => {
    expect(answerOutcome(answer, run({ failed: new ApiError(503, "engine_error") })).title).toBe("Could not send your answer")
    expect(answerOutcome(answer, run({ failed: new ApiError(409, "not_awaiting_approval") })).title).toContain("already answered")
  })
})

describe("the answer toast settles with the step, not the reply (11 Nov)", () => {
  it("says Sent once the payment's result is in, while the Mind still writes", async () => {
    const { foldRun } = await import("@/modules/runs/data/events")
    const args = { to: SHOP, amount: "0.001", token: "USDC" }
    const answer = { runId: "r", toolCallId: "p", action: "approve" as const, tool: "send_payment", args }
    const view = foldRun([
      { type: "tool.approval_required", runId: "r", seq: 1, ts: "2026-11-11T00:00:01Z", toolCallId: "p", tool: "send_payment", args },
      { type: "tool.result", runId: "r", seq: 2, ts: "2026-11-11T00:00:05Z", toolCallId: "p", result: { ...args, status: "sent", txHash: "0xabc" } },
      { type: "tool.called", runId: "r", seq: 3, ts: "2026-11-11T00:00:06Z", toolCallId: "b", tool: "get_balance", args: {} },
    ] as never)
    expect(answerOutcome(answer, { view, streaming: true, failed: null })).toMatchObject({ kind: "sent", title: `Sent 0.001 USDC to 0x1111…1111` })
    expect(answerOutcome(answer, { view: foldRun([]), streaming: true, failed: null }).kind).toBe("sending")
  })
})
