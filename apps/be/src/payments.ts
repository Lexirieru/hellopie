// Payment tools' backend (#42, option B). The engine calls these internal routes with a wallet token
// (src/walletToken.ts) and the engine key; the Mind's key never leaves the backend. A payment is an ERC-20 transfer of
// one of the chain's stablecoins from the owner's Bloxchain governed account, signed by the Mind's key. The account's
// whitelist is the on-chain hard stop (which tokens, which functions); the daily cap is checked here first (Bloxchain has
// no amount limits). A payment over the review threshold is opened on chain as a time-locked request and waits for the
// owner to approve or cancel it (review before settle). Every attempt is stored in agent_payments, refusals included.
import { encodeFunctionData, erc20Abi, getAddress, isAddress, type Address, type Hex } from 'viem'
import { z } from 'zod'
import { agentWallet } from './agentWallet.ts'
import { BloxError, fromJson, requestReview, reviewDecisionToSign, submitReviewDecision, toJson, accountInfo } from './bloxchain.ts'
import { chain, explorerTx, stablecoin } from './chain.ts'
import { newId } from './crypto.ts'
import { pool, query } from './db.ts'
import { HttpError } from './http.ts'
import { checkSpend, fromUnits, sessionOf, toUnits } from './wallets.ts'
import { xlsx } from './xlsx.ts'

export const sendPaymentSchema = z.object({
  to: z.string().refine(isAddress, 'a 0x address').transform((a) => getAddress(a)),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,18})?$/, 'a decimal amount such as "1.50"').refine((v) => /[1-9]/.test(v), 'more than 0'),
  token: z.string().min(2).max(12).default('USDC'),
  purpose: z.string().max(200).optional(),
})

export type PaymentStatus = 'pending' | 'sent' | 'failed' | 'limit_exceeded' | 'not_allowed' | 'pending_review' | 'canceled'
export type PaymentResult = { paymentId: string; status: PaymentStatus; to: string; amount: string; token: string; txHash?: string; explorer?: string; message?: string }

async function finish(id: string, status: PaymentStatus, fields: { txHash?: string; message?: string }) {
  await query('update agent_payments set status = $2, tx_hash = $3, message = $4, updated_at = now() where id = $1',
    [id, status, fields.txHash ?? null, fields.message?.slice(0, 500) ?? null])
}

/** Resolves a token symbol or address to one of the active chain's stablecoins, or 400 unknown_token. */
export function tokenOf(symbolOrAddress: string) {
  const t = stablecoin(symbolOrAddress)
  if (!t) throw new HttpError(400, 'unknown_token', { accepted: chain.stablecoinList.map((s) => s.symbol) })
  return t
}

// `cap` (judge try-out mode, #43): at most `max` payments per user that are sent or still pending, checked and inserted
// in one transaction under a per-user advisory lock, so parallel payments cannot both pass it.
export async function sendPayment(mindId: string, body: z.infer<typeof sendPaymentSchema>, opts: { cap?: { userId: string; max: number; message: string } } = {}): Promise<PaymentResult> {
  const session = await sessionOf(mindId)
  const t = tokenOf(body.token)
  const units = toUnits(body.amount, t.decimals)
  const id = newId('pay')
  const base = { paymentId: id, to: body.to, amount: fromUnits(units, t.decimals), token: t.symbol }
  let refused: string | null = null
  const client = await pool.connect()
  try {
    await client.query('begin')
    if (opts.cap) {
      await client.query('select pg_advisory_xact_lock(4100002, hashtext($1))', [opts.cap.userId])
      const { rows: [{ n }] } = await client.query(
        `select count(*)::int as n from agent_payments p join minds m on m.id = p.mind_id where m.user_id = $1 and p.status in ('sent', 'pending')`, [opts.cap.userId])
      if (n >= opts.cap.max) refused = opts.cap.message
    }
    await client.query('insert into agent_payments (id, mind_id, to_account, token, amount_units, chain_id, status, message) values ($1, $2, $3, $4, $5, $6, $7, $8)',
      [id, mindId, body.to.toLowerCase(), t.symbol, units.toString(), chain.chainId, refused ? 'failed' : 'pending', refused])
    await client.query('commit')
  } catch (e) {
    await client.query('rollback').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  if (refused) return { ...base, status: 'failed', message: refused }

  const spend = await checkSpend(mindId, t.symbol, units, id)
  if (!spend.ok) {
    await finish(id, 'limit_exceeded', { message: spend.message })
    return { ...base, status: 'limit_exceeded', message: spend.message }
  }
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [body.to as Address, units] })
  if (spend.review) {
    try {
      const { txHash, txId } = await requestReview(session.account, { to: t.address, data })
      await query(`update agent_payments set status = 'pending_review', tx_hash = $2, review_tx_id = $3, message = $4, updated_at = now() where id = $1`,
        [id, txHash, txId.toString(), 'waiting for the owner to approve (time-locked request on chain)'])
      return { ...base, status: 'pending_review', txHash, explorer: explorerTx(txHash), message: 'Over the review threshold: the owner must approve this payment in HelloPie before anything moves.' }
    } catch (e) {
      const err = e instanceof BloxError ? e : new BloxError('failed', (e as Error).message.slice(0, 300))
      await finish(id, err.kind, { txHash: err.txHash, message: err.message })
      return { ...base, status: err.kind, message: err.message }
    }
  }
  const out = await agentWallet().execute(session, [{ to: t.address, data }])
  if (out.status === 'sent') {
    await finish(id, 'sent', { txHash: out.txHash })
    return { ...base, status: 'sent', txHash: out.txHash, explorer: explorerTx(out.txHash) }
  }
  await finish(id, out.status, { txHash: out.txHash, message: out.message })
  return { ...base, status: out.status, message: out.message }
}

/** What the owner signs to approve or cancel a payment waiting for review (EIP-712 typed data). */
export async function reviewToSign(mindId: string, paymentId: string, owner: Address | null, decision: 'approve' | 'cancel') {
  const [p] = await query<{ status: PaymentStatus; review_tx_id: string | null }>('select status, review_tx_id from agent_payments where id = $1 and mind_id = $2', [paymentId, mindId])
  if (!p) throw new HttpError(404, 'payment_not_found')
  if (p.status !== 'pending_review' || !p.review_tx_id) throw new HttpError(409, 'not_pending_review', { status: p.status })
  const { account } = await sessionOf(mindId)
  const info = await accountInfo(account)
  if (!owner || info.owner.toLowerCase() !== owner.toLowerCase()) throw new HttpError(403, 'not_account_owner')
  const { unsigned, typedData } = await reviewDecisionToSign(account, info.owner, BigInt(p.review_tx_id), decision)
  await query('update agent_payments set review = $2, updated_at = now() where id = $1', [paymentId, JSON.stringify(toJson({ decision, unsigned }))])
  return { decision, typedData: toJson(typedData) }
}

export const reviewSubmitSchema = z.object({ signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) })

/** Broadcasts the owner's signed decision: approve settles the transfer on chain, cancel closes the request. */
export async function submitReview(mindId: string, paymentId: string, body: z.infer<typeof reviewSubmitSchema>) {
  const [p] = await query<{ status: PaymentStatus; review: unknown }>('select status, review from agent_payments where id = $1 and mind_id = $2', [paymentId, mindId])
  if (!p) throw new HttpError(404, 'payment_not_found')
  if (p.status !== 'pending_review' || !p.review) throw new HttpError(409, 'not_pending_review', { status: p.status })
  const { decision, unsigned } = fromJson<{ decision: 'approve' | 'cancel'; unsigned: Parameters<typeof submitReviewDecision>[1] }>(p.review)
  const { account } = await sessionOf(mindId)
  let txHash: Hex
  try {
    txHash = await submitReviewDecision(account, unsigned, body.signature as Hex, decision)
  } catch (e) {
    throw new HttpError(422, 'review_failed', { reason: (e as Error).message.split('\n')[0].slice(0, 300) })
  }
  const status: PaymentStatus = decision === 'approve' ? 'sent' : 'canceled'
  await query('update agent_payments set status = $2, tx_hash = $3, review = null, message = $4, updated_at = now() where id = $1',
    [paymentId, status, txHash, decision === 'approve' ? 'approved by the owner' : 'canceled by the owner'])
  return { paymentId, status, txHash, explorer: explorerTx(txHash) }
}

export async function walletBalance(mindId: string) {
  const { address } = await sessionOf(mindId)
  const b = await agentWallet().balances(address)
  return {
    address,
    chainId: chain.chainId,
    native: { symbol: chain.nativeSymbol, amount: fromUnits(b.native, 18) },
    balances: b.tokens.map((x) => ({ symbol: x.symbol, amount: fromUnits(x.raw, x.decimals) })),
  }
}

export async function listPayments(mindId: string, limit = 20) {
  const rows = await query<{ id: string; to_account: string; token: string; amount_units: string; status: PaymentStatus; tx_hash: string | null; message: string | null; created_at: Date }>(
    'select id, to_account, token, amount_units, status, tx_hash, message, created_at from agent_payments where mind_id = $1 order by created_at desc limit $2', [mindId, limit])
  return rows.map((p) => {
    const decimals = stablecoin(p.token)?.decimals ?? 6
    return {
      paymentId: p.id, to: p.to_account, amount: fromUnits(p.amount_units, decimals), token: p.token, status: p.status,
      ...(p.tx_hash ? { txHash: p.tx_hash, explorer: explorerTx(p.tx_hash) } : {}), ...(p.message ? { message: p.message } : {}), at: p.created_at.toISOString(),
    }
  })
}

// CSV of a Mind's payments for an accountant (realworld track): one row per attempt, newest first, in words that need
// no explaining. "Approved by" comes from the run that made the payment: a `tool.called` with `approvedBy: "rule"` is the
// owner's auto-approve rule (#167), a `tool.approval_required` for the same call is the owner's own approval.
const CSV_STATUS: Record<PaymentStatus, string> = {
  sent: 'sent', pending: 'pending', failed: 'failed (no money moved)',
  limit_exceeded: 'refused, over the daily cap (no money moved)', not_allowed: 'refused by the governed account (no money moved)',
  pending_review: 'waiting for the owner to approve (no money moved yet)', canceled: 'canceled by the owner (no money moved)',
}
export const CSV_HEADER = ['Date (UTC)', 'Status', 'Direction', 'Amount', 'Token', 'Counterparty', 'Approved by', 'Transaction hash', 'Explorer link', 'Note']
// RFC 4180 quoting, and a leading ' on a cell that a spreadsheet would read as a formula.
export function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export interface PaymentRow { at: Date; status: string; direction: 'out'; amount: string; token: string; counterparty: string; approvedBy: string; txHash: string; explorer: string; note: string }
// The rows behind both downloads (CSV and Excel), newest first.
export async function paymentRows(mindId: string, limit = 10_000): Promise<PaymentRow[]> {
  // One pass: the payment calls in this Mind's runs, then who approved each, then the rows (no per-row subqueries).
  const rows = await query<{ id: string; created_at: Date; status: PaymentStatus; token: string; amount_units: string; to_account: string; tx_hash: string | null; message: string | null; approved_by: string | null }>(
    `with calls as (
       select e.payload->'result'->>'paymentId' as payment_id, e.run_id, e.payload->>'toolCallId' as call
       from run_events e join runs r on r.id = e.run_id
       where r.mind_id = $1 and e.type in ('tool.result', 'tool.error') and e.payload->'result' ? 'paymentId'
     ), approvals as (
       select c.payment_id,
         bool_or(a.type = 'tool.called' and a.payload->>'approvedBy' = 'rule') as by_rule,
         bool_or(a.type = 'tool.approval_required') as by_owner
       from calls c join run_events a on a.run_id = c.run_id and a.type in ('tool.called', 'tool.approval_required') and a.payload->>'toolCallId' = c.call
       group by c.payment_id
     )
     select p.id, p.created_at, p.status, p.token, p.amount_units, p.to_account, p.tx_hash, p.message,
       case when ap.by_rule then 'your rule' when ap.by_owner then 'owner' end as approved_by
     from agent_payments p
     left join approvals ap on ap.payment_id = p.id
     where p.mind_id = $1 order by p.created_at desc limit $2`, [mindId, limit])
  return rows.map((p) => ({
    at: p.created_at,
    status: CSV_STATUS[p.status] ?? p.status,
    direction: 'out' as const,
    amount: fromUnits(p.amount_units, stablecoin(p.token)?.decimals ?? 6),
    token: p.token,
    counterparty: p.to_account,
    approvedBy: p.approved_by ?? '',
    txHash: p.tx_hash ?? '',
    explorer: p.tx_hash ? explorerTx(p.tx_hash) : '',
    note: p.message ?? '',
  }))
}

export async function paymentsCsv(mindId: string, limit = 10_000): Promise<string> {
  const lines = [CSV_HEADER, ...(await paymentRows(mindId, limit)).map((p) => [
    p.at.toISOString().replace('T', ' ').slice(0, 19), p.status, p.direction, p.amount, p.token, p.counterparty, p.approvedBy, p.txHash, p.explorer, p.note,
  ])]
  // A BOM so Excel opens it as UTF-8; CRLF line ends per RFC 4180.
  return '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// The same rows as an Excel workbook (#298): typed cells, so the columns, the amounts and the dates come out right in
// any locale, which a CSV can't do (Excel on a comma-decimal locale splits on `;`). An amount that a JS number can't
// hold exactly (more than ~15 significant digits) stays text rather than being rounded.
export async function paymentsXlsx(mindId: string, limit = 10_000): Promise<Buffer> {
  const amount = (s: string) => (String(Number(s)) === s ? Number(s) : s)
  return xlsx({
    name: 'Payments',
    header: CSV_HEADER,
    widths: [20, 30, 10, 14, 8, 44, 12, 68, 80, 40],
    rows: (await paymentRows(mindId, limit)).map((p) => [
      p.at, p.status, p.direction, amount(p.amount), p.token, p.counterparty, p.approvedBy, p.txHash,
      p.explorer ? { text: p.explorer, link: p.explorer } : '', p.note,
    ]),
  })
}
