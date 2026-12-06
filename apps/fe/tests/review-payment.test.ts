import { describe, expect, it } from "vitest"
import type { ToolStep } from "@/modules/runs/data/events"

// A payment over the review amount comes back `pending_review` with the tx of the time-locked request, not of a
// transfer: the toast must not say it was sent (E2E, 6 Dec 2026).
const step = (result: unknown): ToolStep =>
  ({ toolCallId: "c1", tool: "send_payment", status: "ok", args: { to: "0x0EdB51213060294481bfD6Df1dB8B6A641ee3117", amount: "0.2", token: "USDC" }, result }) as ToolStep

describe("answer toast for a payment held for review", () => {
  const answer = { runId: "r1", toolCallId: "c1", action: "approve" as const, tool: "send_payment", args: {} }
  const run = (result: unknown) => ({ view: { tools: [step(result)] } as never, streaming: false, failed: null })

  it("says it waits for review, with no tx link", async () => {
    const { answerOutcome } = await import("@/modules/chat/data/answer")
    const out = answerOutcome(answer, run({ to: "0x0EdB51213060294481bfD6Df1dB8B6A641ee3117", amount: "0.2", token: "USDC", status: "pending_review", txHash: "0xabc" }))
    expect(out.title).toBe("0.20 USDC to 0x0EdB…3117 waits for your review")
    expect(out.txHash).toBeUndefined()
    expect(out.detail).toContain("Nothing has moved yet")
  })

  it("still says Sent for a payment that went out", async () => {
    const { answerOutcome } = await import("@/modules/chat/data/answer")
    const out = answerOutcome(answer, run({ to: "0x0EdB51213060294481bfD6Df1dB8B6A641ee3117", amount: "0.2", token: "USDC", status: "sent", txHash: "0xabc" }))
    expect(out).toMatchObject({ kind: "sent", txHash: "0xabc" })
    expect(out.title.startsWith("Sent ")).toBe(true)
  })
})
