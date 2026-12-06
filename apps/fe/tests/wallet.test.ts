import { afterEach, describe, expect, it, vi } from "vitest"
import { fromUnits, toUnits } from "@/lib/amount"
import { shortAddress } from "@/lib/format"
import { guardTestLine, walletApi, type ApiPayment } from "@/modules/wallet/api"
import { ApiError } from "@/lib/api"
import { activityLine, filterActivity } from "@/modules/wallet/data/activity"
import { mainBalance } from "@/modules/minds/data/minds"

const SHOP = "0x1111111111111111111111111111111111111111"
const pay = (status: ApiPayment["status"], amount: string, at: string, token = "EURC", message?: string): ApiPayment => ({ paymentId: `${status}${at}`, to: SHOP, amount, token, status, at, ...(message ? { message } : {}) })

describe("token units", () => {
  it("converts exactly both ways", () => {
    expect(toUnits("1.5", 6)).toBe(BigInt(1_500_000))
    expect(toUnits("0.000001", 6)).toBe(BigInt(1))
    expect(toUnits("0.0000001", 6)).toBeNull()
    expect(toUnits("1,5", 6)).toBeNull()
    expect(fromUnits(BigInt(1_500_000), 6)).toBe("1.5")
    expect(fromUnits("1", 6)).toBe("0.000001")
  })
})

describe("activity (W1)", () => {
  const now = new Date("2026-11-09T15:00:00")
  it("reads each payment plainly, with no dot separators and never a refusal as sent", () => {
    const sent = activityLine(pay("sent", "1.5", "2026-11-09T10:42:00"), now)
    expect(sent).toMatchObject({ title: `Paid ${shortAddress(SHOP)}`, amount: "−1.50 EURC", badge: "Sent", tone: "sent" })
    expect(sent.note.startsWith("Today, ")).toBe(true)
    const over = activityLine(pay("limit_exceeded", "25", "2026-11-08T10:00:00"), now)
    expect(over).toMatchObject({ title: `Tried 25.00 EURC to ${shortAddress(SHOP)}`, badge: "Blocked", tone: "blocked" })
    expect(over.note).toContain("over your spend limit")
    const notAllowed = activityLine(pay("not_allowed", "1", "2026-11-08T10:00:00", "USDC"), now)
    expect(notAllowed.note).toContain("the Mind's role does not allow it")
    expect(activityLine(pay("sent", "0.01", "2026-11-09T10:00:00", "USDC", "x402: a search"), now).title).toBe("Bought a search")
    for (const l of [sent, over, notAllowed]) expect(JSON.stringify(l)).not.toMatch(/[·—–]|NEAR/)
  })
  it("reads the Mind's credit top-ups and bridge sends, which count against the cap (paymentId from the answer)", () => {
    const CREDITS = "0x4444444444444444444444444444444444444444"
    const top: ApiPayment = { paymentId: "p-top", to: CREDITS, amount: "2", token: "USDC", status: "sent", at: "2026-11-09T10:00:00", message: `Credits top-up for ${SHOP}` }
    expect(activityLine(top, now, CREDITS)).toMatchObject({ title: "Topped up your credits", amount: "−2.00 USDC", badge: "Sent" })
    // A refused one's message is the refusal, so the Credits address tells it apart.
    const refused: ApiPayment = { ...top, paymentId: "p-top2", status: "limit_exceeded", message: "over the daily cap: 1 of 1 USDC already used in 24 h" }
    expect(activityLine(refused, now, CREDITS)).toMatchObject({ title: "Tried 2.00 USDC to your credits", badge: "Blocked" })
    const bridge: ApiPayment = { paymentId: "p-br", to: SHOP, amount: "5", token: "USDC", status: "sent", at: "2026-11-09T11:00:00", message: "LI.FI bridge 5 USDC to chain 11155111 via across" }
    expect(activityLine(bridge, now).title).toBe(`Bridged to ${shortAddress(SHOP)}`)
    expect(filterActivity([top, refused, bridge], "blocked")).toHaveLength(1)
  })

  it("filters sent and blocked", () => {
    const list = [pay("sent", "1.5", "2026-11-09T10:00:00"), pay("sent", "2", "2026-11-09T11:00:00"), pay("limit_exceeded", "25", "2026-11-09T12:00:00"), pay("not_allowed", "1", "2026-11-09T12:00:00")]
    expect(filterActivity(list, "blocked")).toHaveLength(2)
    expect(filterActivity(list, "sent")).toHaveLength(2)
    expect(filterActivity(list, "all")).toHaveLength(4)
  })
})

describe("wallet helpers", () => {
  it("shortens 0x addresses only", () => {
    expect(shortAddress(SHOP)).toBe("0x1111…1111")
    expect(shortAddress("not-an-address")).toBe("not-an-address")
  })
  it("picks the stablecoin the wallet holds the most of for the Mind switcher", () => {
    expect(mainBalance([{ symbol: "EURC", amount: "2" }, { symbol: "USDC", amount: "10.5" }])).toEqual({ symbol: "USDC", amount: "10.5" })
    expect(mainBalance([{ symbol: "EURC", amount: "0" }, { symbol: "USDC", amount: "0" }])).toEqual({ symbol: "EURC", amount: "0" })
    expect(mainBalance(null)).toBeUndefined()
    expect(mainBalance([])).toBeUndefined()
  })
})

describe("the on-chain guard test (role card)", () => {
  afterEach(() => vi.unstubAllGlobals())
  const result = {
    txHash: `0x${"ab".repeat(32)}`,
    explorer: `https://sepolia.basescan.org/tx/0x${"ab".repeat(32)}`,
    reason: "TargetNotWhitelisted",
    target: { address: "0x4200000000000000000000000000000000000006", label: "WETH", function: "transfer" },
  }

  it("POSTs to the Mind's guard-test route and reads the rejection with its explorer link", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(result), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    const out = await walletApi.guardTest("mnd_1")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url.endsWith("/minds/mnd_1/wallet/guard-test")).toBe(true)
    expect(init.method).toBe("POST")
    expect(out.explorer).toBe(result.explorer)
    expect(guardTestLine(out)).toBe("Rejected on chain: TargetNotWhitelisted (WETH transfer)")
  })

  it("passes the once-a-minute limit through as an ApiError with the wait", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "guard_test_rate_limited", retryAfterSec: 42 }), { status: 429 })))
    const err = await walletApi.guardTest("mnd_1").catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe("guard_test_rate_limited")
    expect((err as ApiError).details.retryAfterSec).toBe(42)
  })
})
