// FX through Uniswap v3 on the active chain (chains/chains.json `uniswap`). On Base Sepolia the one funded FX pair is
// USDC/EURC at the 0.05% fee tier (pool 0x43047A302cD99DDb32E32B2886B40935b60aD2C1, checked by RPC 6 Dec 2026: 1 USDC
// quoted 0.9358 EURC through QuoterV2). The story: a Mind pays a supplier in Europe in EUR.
//
//   quote  QuoterV2.quoteExactInputSingle (an eth_call; nothing is signed or sent)
//   swap   approve(SwapRouter02, amount) + SwapRouter02.exactInputSingle, sent from the Mind's governed account through
//          the Mind's role, one call after the other. On chain the account only lets the role call whitelisted targets
//          and functions (USDC/EURC approve, SwapRouter02 exactInputSingle); the daily caps are not on chain (Bloxchain
//          has no amount limits): HelloPie's backend checks them before it broadcasts.
//
// Only QuoterV2 and SwapRouter02 are used. The Uniswap Trading API is not called (chains/chains.json still lists its
// `tradingApiUrl`, unused).
import { encodeFunctionData, erc20Abi, parseAbi, type Address, type Hex } from 'viem'
import { z } from 'zod'
import { chain, rpc, stablecoin, type Stablecoin } from './chain.ts'
import { HttpError } from './http.ts'
import { fromUnits, toUnits } from './wallets.ts'

export const QUOTER_V2_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
])
export const SWAP_ROUTER02_ABI = parseAbi([
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
])

export const fxSchema = z.object({
  sell: z.string().min(2).max(10),
  buy: z.string().min(2).max(10),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,18})?$/),
  // Most the price may move against the quote before the swap reverts, in basis points (default 0.5%).
  slippageBps: z.number().int().min(1).max(500).optional(),
  // Pay the converted amount straight to someone else (a supplier). Default: the Mind's own wallet.
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional(),
})
export type FxAsk = z.infer<typeof fxSchema>

function uni() {
  if (!chain.uniswap) throw new HttpError(409, 'fx_not_on_this_chain')
  return chain.uniswap
}

function token(symbol: string): Stablecoin {
  const t = stablecoin(symbol)
  if (!t) throw new HttpError(400, 'unknown_token', { accepted: chain.stablecoinList.map((x) => x.symbol) })
  return t
}

/** The pool fee for a pair the chain lists, either direction. */
function feeFor(a: Stablecoin, b: Stablecoin): number {
  const p = uni().pairs.find((x) => (x.a === a.symbol && x.b === b.symbol) || (x.a === b.symbol && x.b === a.symbol))
  if (!p) throw new HttpError(400, 'no_pool_for_pair', { pairs: uni().pairs.map((x) => `${x.a}/${x.b}`) })
  return p.fee
}

export type FxQuote =
  | { status: 'quoted'; sell: { token: string; amount: string }; buy: { token: string; amount: string }; rate: number; fee: string; feeTier: number; source: string; chain: string; canSwap: true; units: { in: string; out: string } }
  | { status: 'no_quote'; reason: string }

let quoter = async (tokenIn: Address, tokenOut: Address, amountIn: bigint, fee: number): Promise<bigint> => {
  const { result } = await rpc().simulateContract({ address: uni().quoterV2, abi: QUOTER_V2_ABI, functionName: 'quoteExactInputSingle', args: [{ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n }] })
  return result[0]
}
/** Tests only: a fake quoter. */
export const setQuoter = (q: typeof quoter) => { quoter = q }

/** A Uniswap v3 price for one conversion. Also sold to other agents over x402 (`src/x402Sell.ts`). */
export async function quoteFx(b: FxAsk): Promise<FxQuote> {
  const sell = token(b.sell)
  const buy = token(b.buy)
  if (sell.address === buy.address) throw new HttpError(400, 'same_token')
  const fee = feeFor(sell, buy)
  const amountIn = toUnits(b.amount, sell.decimals)
  let out: bigint
  try {
    out = await quoter(sell.address, buy.address, amountIn, fee)
  } catch (e) {
    return { status: 'no_quote', reason: (e as Error).message.split('\n')[0].slice(0, 160) }
  }
  if (out <= 0n) return { status: 'no_quote', reason: 'pool returned nothing' }
  return {
    status: 'quoted',
    sell: { token: sell.symbol, amount: fromUnits(amountIn, sell.decimals) },
    buy: { token: buy.symbol, amount: fromUnits(out, buy.decimals) },
    rate: Number(fromUnits(out, buy.decimals)) / Number(b.amount),
    fee: fromUnits((amountIn * BigInt(fee)) / 1_000_000n, sell.decimals),
    feeTier: fee,
    source: 'Uniswap v3',
    chain: chain.name,
    canSwap: true,
    units: { in: amountIn.toString(), out: out.toString() },
  }
}

/**
 * The calls a swap sends from the Mind's account: approve the router for exactly the amount, then exactInputSingle
 * with a minimum out from the quote less the slippage. Returns the quote too, for the receipt.
 */
export async function swapCalls(b: FxAsk, from: Address): Promise<{ quote: Extract<FxQuote, { status: 'quoted' }>; calls: { to: Address; data: Hex }[]; minOut: bigint } | { quote: Extract<FxQuote, { status: 'no_quote' }> }> {
  const q = await quoteFx(b)
  if (q.status !== 'quoted') return { quote: q }
  const sell = token(b.sell)
  const buy = token(b.buy)
  const amountIn = BigInt(q.units.in)
  const minOut = (BigInt(q.units.out) * BigInt(10_000 - (b.slippageBps ?? 50))) / 10_000n
  const router = uni().swapRouter02
  const calls = [
    { to: sell.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [router, amountIn] }) },
    {
      to: router,
      data: encodeFunctionData({
        abi: SWAP_ROUTER02_ABI,
        functionName: 'exactInputSingle',
        args: [{ tokenIn: sell.address, tokenOut: buy.address, fee: q.feeTier, recipient: (b.recipient as Address | undefined) ?? from, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }],
      }),
    },
  ]
  return { quote: q, calls, minOut }
}
