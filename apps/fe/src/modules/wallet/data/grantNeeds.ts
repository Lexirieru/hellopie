// What setting up a Mind's wallet costs the owner. With a Bloxchain governed account only the mint is a transaction
// from the owner's own wallet (BasicFactory.cloneBlox); the account's configuration (guard, role) and every later
// payment are signatures that HelloPie's relayer broadcasts and pays gas for. So the owner needs a little of the
// native coin (ETH) for the mint's gas, nothing else. No dependencies, so tests import it as is.

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

/**
 * The most the mint can cost: the gas limit the backend gives (`plan.mint.sendGasLimit`, Bloxchain's mint needs more
 * than an eth_call default) times the current max fee per gas. A wallet refuses to send unless it holds this much,
 * even though the real fee is usually lower. Null while either is unknown.
 */
export function mintCost(gasLimit: string | bigint | null | undefined, maxFeePerGas: bigint | null | undefined): bigint | null {
  if (gasLimit === null || gasLimit === undefined || maxFeePerGas === null || maxFeePerGas === undefined) return null
  try {
    return BigInt(gasLimit) * maxFeePerGas
  } catch {
    return null
  }
}

/** Every amount the owner must hold for the setup, keyed by lowercase token address (the zero address is the native coin). */
export function setupNeeds(cost: bigint | null): Map<string, bigint> {
  return cost && cost > BigInt(0) ? new Map([[ZERO_ADDRESS, cost]]) : new Map()
}

/** `amount` plus 10% and one hundredth of a unit, so a fee that moves a little between the check and the send still fits. */
export function padded(amount: bigint, decimals: number): bigint {
  return amount + amount / BigInt(10) + BigInt(10) ** BigInt(Math.max(0, decimals - 2))
}

/** What is missing per token: need minus held, only where positive. */
export function shortfalls(needs: Map<string, bigint>, held: Map<string, bigint>): Map<string, bigint> {
  const out = new Map<string, bigint>()
  for (const [token, amount] of needs) {
    const have = held.get(token) ?? BigInt(0)
    if (amount > have) out.set(token, amount - have)
  }
  return out
}
