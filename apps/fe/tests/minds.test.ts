import { afterEach, describe, expect, it, vi } from "vitest"
import { walletApi } from "@/modules/wallet/api"

afterEach(() => vi.unstubAllGlobals())

describe("walletApi.wallet", () => {
  it("returns null when the Mind has no wallet yet (404 no_wallet)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "no_wallet" }, { status: 404 })))
    await expect(walletApi.wallet("m1")).resolves.toBeNull()
  })

  it("returns null while the governed account is still being set up (status pending, no account yet)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ wallet: { address: null, status: "pending", explorer: null, chainId: 84532, native: null, balances: null, session: {} } })))
    await expect(walletApi.wallet("m1")).resolves.toBeNull()
  })

  it("returns an active account", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ wallet: { address: "0x2222222222222222222222222222222222222222", status: "active", explorer: "https://x/address/0x22", chainId: 84532, native: null, balances: null, session: {} } })))
    await expect(walletApi.wallet("m1")).resolves.toMatchObject({ address: "0x2222222222222222222222222222222222222222", status: "active" })
  })

  it("still throws other errors (e.g. 502 rpc_unreachable)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "rpc_unreachable" }, { status: 502 })))
    await expect(walletApi.wallet("m1")).rejects.toMatchObject({ status: 502, code: "rpc_unreachable" })
  })
})

describe("chat titles (#207)", () => {
  it("trims, joins spaces and keeps 1 to 60 characters", async () => {
    const { cleanTitle } = await import("@/modules/minds/hooks/useThreadActions")
    expect(cleanTitle("  Rent   for  March ")).toBe("Rent for March")
    expect(cleanTitle("   ")).toBeNull()
    expect(cleanTitle("x".repeat(61))).toBeNull()
    expect(cleanTitle("x".repeat(60))).toHaveLength(60)
  })
})
