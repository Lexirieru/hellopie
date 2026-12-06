// Sample data for working on the page without a backend (STATUS_FIXTURE=1 bun run dev). Services, groups and impact
// lines are the backend's (apps/be/src/status.ts SERVICES); the outages are made up: NEAR AI's embeddings down,
// the x402 facilitator half down, Uniswap quotes slow, everything else answering.
import type { BucketState, Service, Status } from "./status"

const BUCKETS = 48
const HALF_HOUR = 30 * 60 * 1000

function history(now: number, badFrom: number, bad: BucketState): Service["history"] {
  return Array.from({ length: BUCKETS }, (_, i) => ({
    start: new Date(now - (BUCKETS - i) * HALF_HOUR).toISOString(),
    status: i < 4 ? "none" : i >= badFrom ? bad : "operational",
    checks: i < 4 ? 0 : 6,
    bad: i >= badFrom && bad !== "operational" ? (i === badFrom ? 3 : 6) : 0,
    detail: i >= badFrom && bad === "down" ? "No answer in time" : null,
  }))
}

export function fixture(): Status {
  const now = Date.now()
  const at = new Date(now - 90_000).toISOString()
  const ok = (id: string, name: string, group: Service["group"], latencyMs: number, impact: string): Service => ({
    id, name, group, status: "operational", latencyMs, checkedAt: at, detail: null, impact, uptime24h: 100, uptime7d: 99.95, history: history(now, BUCKETS, "operational"),
  })
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
  return {
    updatedAt: at,
    overall: "down",
    incidents: [
      { service: "x402-facilitator", name: "x402 facilitator (Base Sepolia)", status: "down", start: iso(2 * 3_600_000), end: null, minutes: 120, detail: "Facilitator answered 503" },
      { service: "nearai-embeddings", name: "NEAR AI Cloud: embeddings", status: "down", start: iso(9 * 3_600_000), end: null, minutes: 540, detail: "No answer in 8 s" },
      { service: "uniswap-quote", name: "Uniswap USDC/EURC quotes", status: "degraded", start: iso(30 * 3_600_000), end: iso(29.5 * 3_600_000), minutes: 30, detail: "Answered in 11.2 s" },
    ],
    services: [
      ok("hellopie-api", "HelloPie API", "HelloPie", 42, "The web app, sign-in and every Mind stop working."),
      ok("hellopie-engine", "HelloPie engine", "HelloPie", 18, "Minds cannot reply, run skills or run Autopilot jobs."),
      ok("nearai-chat", "NEAR AI Cloud: chat (private TEE)", "AI", 1450, "Minds cannot reply; nothing is paid or charged without a reply."),
      { ...ok("nearai-embeddings", "NEAR AI Cloud: embeddings", "AI", 0, "Chats and Autopilot run without searching past chats until it answers."), status: "down", latencyMs: null, detail: "No answer in 8 s", uptime24h: 62.5, uptime7d: 94.6, history: history(now, 30, "down") },
      ok("base-rpc", "Base Sepolia RPC", "Base", 180, "Sign-in, credit balances, top-ups and charges wait until it answers; nothing is charged twice."),
      { ...ok("x402-facilitator", "x402 facilitator (Base Sepolia)", "Base", 0, "Pay-per-request purchases (x402) cannot settle; nothing is paid without a settlement."), status: "down", latencyMs: null, detail: "Facilitator answered 503", uptime24h: 91.67, uptime7d: 98.8, history: history(now, 44, "down") },
      { ...ok("uniswap-quote", "Uniswap USDC/EURC quotes", "Base", 11200, "USDC to EURC payouts cannot be quoted or swapped; nothing is sent at a stale price."), status: "degraded", detail: "Answered in 11.2 s", uptime24h: 100, uptime7d: 100 },
      ok("tee-explorer", "TEE Attestation Explorer", "Partners", 640, "Check it in TEE Explorer cannot open a report; replies are still verified."),
    ],
  }
}
