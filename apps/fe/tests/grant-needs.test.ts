import { describe, expect, it } from "vitest"
import { encodeEventTopics, padHex, type Hex } from "viem"
import { mintCost, padded, setupNeeds, shortfalls, ZERO_ADDRESS } from "@/modules/wallet/data/grantNeeds"
import { accountFromReceipt, agentIdFromReceipt, agentUri, BASIC_FACTORY_ABI, IDENTITY_REGISTRY_ABI, recoveryProblem, reviveTypedData } from "@/modules/wallet/bloxchain"

const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e"
const usdc = USDC.toLowerCase()
const FACTORY = "0xd0b7fb73518a6f02a06213c909ecb9f410c48da8"
const OWNER = "0x1111111111111111111111111111111111111111"
const CLONE = "0x2222222222222222222222222222222222222222"
const IMPL = "0xcd82b509a099b69e612ebc8c20bbe9f900b17402"
const RELAYER = "0x3333333333333333333333333333333333333333"

describe("mintCost and setupNeeds", () => {
  it("is the backend's gas limit times the max fee per gas, the native coin only", () => {
    const cost = mintCost("1200000", BigInt(2_000_000))
    expect(cost).toBe(BigInt(2_400_000_000_000))
    expect(setupNeeds(cost).get(ZERO_ADDRESS)).toBe(BigInt(2_400_000_000_000))
    expect(setupNeeds(cost).size).toBe(1)
  })
  it("is unknown until both are known", () => {
    expect(mintCost(undefined, BigInt(1))).toBeNull()
    expect(mintCost("100", undefined)).toBeNull()
    expect(mintCost("not a number", BigInt(1))).toBeNull()
    expect(setupNeeds(null).size).toBe(0)
  })
})

describe("shortfalls and padded", () => {
  it("what is missing, per token, only where short (0.5 USDC held against 1.026841 needed)", () => {
    const s = shortfalls(new Map([[ZERO_ADDRESS, BigInt(100)], [usdc, BigInt(1026841)]]), new Map([[ZERO_ADDRESS, BigInt(200)], [usdc, BigInt(500000)]]))
    expect(s.get(usdc)).toBe(BigInt(526841))
    expect(s.has(ZERO_ADDRESS)).toBe(false)
  })
  it("pads by 10% and a hundredth of a unit", () => {
    expect(padded(BigInt(526841), 6)).toBe(BigInt(526841 + 52684 + 10000))
  })
})

describe("the mint receipt", () => {
  const cloned = { address: FACTORY as Hex, data: "0x" as Hex, topics: encodeEventTopics({ abi: BASIC_FACTORY_ABI, eventName: "BloxCloned", args: { original: IMPL, clone: CLONE, initialOwner: OWNER } }) as Hex[] }
  it("reads the new account from the factory's BloxCloned log", () => {
    expect(accountFromReceipt({ logs: [cloned] }, FACTORY)?.toLowerCase()).toBe(CLONE)
  })
  it("ignores the same event from another address, and a receipt without it", () => {
    expect(accountFromReceipt({ logs: [{ ...cloned, address: OWNER as Hex }] }, FACTORY)).toBeNull()
    expect(accountFromReceipt({ logs: [] }, FACTORY)).toBeNull()
  })
})

describe("recoveryProblem", () => {
  it("wants an address that is neither the owner nor HelloPie's relayer", () => {
    expect(recoveryProblem("", OWNER, RELAYER)).toMatch(/Enter/)
    expect(recoveryProblem("0x12", OWNER, RELAYER)).toMatch(/not an EVM address/)
    expect(recoveryProblem(OWNER.toUpperCase().replace("0X", "0x"), OWNER, RELAYER)).toMatch(/different address/)
    expect(recoveryProblem(RELAYER, OWNER, RELAYER)).toMatch(/relayer/)
    expect(recoveryProblem(CLONE, OWNER, RELAYER)).toBeNull()
  })
})

describe("reviveTypedData", () => {
  it("turns the backend's \"123n\" strings back into bigints and drops EIP712Domain", () => {
    const t = reviveTypedData({
      domain: { name: "Bloxchain", chainId: "84532n", verifyingContract: CLONE },
      types: { EIP712Domain: [{ name: "name", type: "string" }], MetaTransaction: [{ name: "nonce", type: "uint256" }] },
      primaryType: "MetaTransaction",
      message: { nonce: "7n", note: "7 apples", nested: { value: "1000000n" } },
    })
    expect(t.domain.chainId).toBe(BigInt(84532))
    expect(t.message.nonce).toBe(BigInt(7))
    expect(t.message.note).toBe("7 apples")
    expect((t.message.nested as { value: bigint }).value).toBe(BigInt(1_000_000))
    expect(Object.keys(t.types)).toEqual(["MetaTransaction"])
  })
})

describe("ERC-8004 registration", () => {
  const REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e"
  it("reads the agent id minted to the owner", () => {
    const topics = encodeEventTopics({ abi: IDENTITY_REGISTRY_ABI, eventName: "Transfer", args: { from: ZERO_ADDRESS, to: OWNER, tokenId: BigInt(1234) } }) as Hex[]
    expect(agentIdFromReceipt({ logs: [{ address: REGISTRY as Hex, data: "0x", topics }] }, REGISTRY, OWNER)).toBe("1234")
    const other = encodeEventTopics({ abi: IDENTITY_REGISTRY_ABI, eventName: "Transfer", args: { from: padHex("0x1", { size: 20 }), to: OWNER, tokenId: BigInt(1) } }) as Hex[]
    expect(agentIdFromReceipt({ logs: [{ address: REGISTRY as Hex, data: "0x", topics: other }] }, REGISTRY, OWNER)).toBeNull()
  })
  it("puts the registration file in a data URI with the account", () => {
    const uri = agentUri({ mindName: "Penny", chainId: 84532, chainName: "Base Sepolia", account: CLONE, web: "https://app.example/minds/m1" })
    expect(uri.startsWith("data:application/json;base64,")).toBe(true)
    const file = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString("utf8"))
    expect(file.name).toBe("Penny (HelloPie)")
    expect(file.services).toContainEqual({ name: "agentWallet", endpoint: `eip155:84532:${CLONE}` })
  })
})
