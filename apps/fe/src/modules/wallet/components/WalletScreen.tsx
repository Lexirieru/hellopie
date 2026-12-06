"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BadgeCheckIcon, CheckIcon, CircleSlashIcon, FileDownIcon, FileSpreadsheetIcon, HourglassIcon, PenLineIcon, PlusIcon, ShieldCheckIcon, WalletIcon, XIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import type { Address } from "viem"
import { cn } from "cn"
import { CopyButton } from "@/components/elements/CopyButton"
import { RollingAmount } from "@/components/elements/RollingAmount"
import { EmptyState } from "@/components/elements/EmptyState"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { PageTitle } from "@/components/elements/PageTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/elements/Spinner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ApiError, apiUrl, isApiCode } from "@/lib/api"
import { Input } from "@/components/ui/input"
import { formatAmount, shortAddress } from "@/lib/format"
import { fromUnits, toUnits } from "@/lib/amount"
import { Logo } from "@/modules/credits/components/LogoSelect"
import { mindKeys } from "@/lib/queryKeys"
import { useChainInfo } from "@/providers/WalletProvider"
import { TryOutLockedDialog, useTryOutLock } from "@/modules/auth/components/TryOutLockedDialog"
import { useIsTryOut } from "@/modules/auth/hooks/useSession"
import { useMind, useMindWallet, usePayments } from "@/modules/minds/hooks/useMinds"
import { useOwnerWrite } from "@/modules/credits/components/TopUpPanel"
import { decidePayment, revokeMindRole } from "@/modules/wallet/bloxchain"
import { guardTestLine, identityApi, walletApi, type ApiPayment, type ApiWallet, type GuardTestResult } from "@/modules/wallet/api"
import { ConnectWalletDialog } from "@/modules/wallet/components/ConnectWalletDialog"
import { FundFromWallet, tokenLogo } from "@/modules/wallet/components/FundFromWallet"
import { RegisterIdentity } from "@/modules/wallet/components/RegisterIdentity"
import { activityLine, filterActivity, needsReview, spentToday, type ActivityFilter } from "@/modules/wallet/data/activity"
import { sessionActive } from "@/modules/wallet/data/checks"
import { ownerWalletError } from "@/modules/wallet/data/ownerWalletError"

/**
 * Wallet (design "5 · Money", W1): the owner's Bloxchain governed account the Mind acts from, its balances, the role
 * the Mind holds on it (daily caps checked by HelloPie's backend, the contracts it may call, enforced on chain) with
 * Change limits and Revoke, the Mind's agent identities (ERC-8004, ENS name), and recent activity with Approve and
 * Cancel for payments waiting for review. Try-out users only read.
 */
export function WalletScreen({ mindId }: { mindId: string }) {
  const mind = useMind(mindId).data
  const walletQuery = useMindWallet(mindId)
  const wallet = walletQuery.data
  const demo = useIsTryOut()
  const locked = useTryOutLock()
  const [connect, setConnect] = useState(false)
  const name = mind?.name ?? "Your Mind"
  const sessionLive = Boolean(wallet && sessionActive(wallet))
  const start = () => (demo ? locked.lock("wallet") : setConnect(true))

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6 xl:p-8">
      <PageTitle
        title="Wallet"
        description={wallet ? `${name} acts from your Bloxchain governed account, only inside the role you granted.` : `${name} has no wallet, so it can't pay for anything yet.`}
        actions={wallet && !sessionLive ? <Button onClick={start}>Grant the role again</Button> : undefined}
      />

      {walletQuery.isPending ? (
        <Loading />
      ) : walletQuery.isError ? (
        <Card>
          <ErrorRetry message="Could not read the wallet. Please try again later." onRetry={() => void walletQuery.refetch()} />
        </Card>
      ) : !wallet ? (
        <EmptyState icon={<WalletIcon />} title={`${name} doesn't have a wallet yet`} description={`${name} can chat and plan without one. To let it pay, convert currencies and top up your credits, create a Bloxchain governed account your wallet owns and give ${name} a role with limits.`}>
          <Button onClick={start}><WalletIcon /> Connect a wallet</Button>
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <Balance wallet={wallet} name={name} />
            <Activity mindId={mindId} name={name} readOnly={demo} />
          </div>
          <aside className="flex flex-col gap-6 xl:sticky xl:top-8 xl:w-[380px] xl:shrink-0">
            <SessionCard mindId={mindId} name={name} wallet={wallet} readOnly={demo} onRegrant={start} />
            <IdentityCard mindId={mindId} name={name} readOnly={demo} walletAddress={wallet.address} />
          </aside>
        </div>
      )}

      <TryOutLockedDialog action={locked.action} name={name} onClose={locked.close} />
      {!demo ? <ConnectWalletDialog mindId={mindId} mindName={name} open={connect} onOpenChange={setConnect} knownAccount={wallet?.address ?? null} /> : null}
    </div>
  )
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("flex flex-col gap-4 rounded-lg border border-border bg-surface p-5", className)}>{children}</section>
}

const assetLogo = tokenLogo

/**
 * The wallet card (Ancung, 5 Dec 2026, from a preview she picked; the three numbers side by side read untidy, like
 * Credits did): the dollar stablecoins together lead, Add funds beside them (the main button while the wallet is
 * empty), then a row per asset with its logo, the native coin named for what it pays, plain links without icons.
 */
function Balance({ wallet, name }: { wallet: ApiWallet; name: string }) {
  const info = useChainInfo()
  const [adding, setAdding] = useState(false)
  const usd = new Set((info?.stablecoins ?? []).filter((t) => t.currency === "USD").map((t) => t.symbol))
  const dollars = (wallet.balances ?? []).filter((b) => usd.has(b.symbol)).reduce((n, b) => n + (toUnits(b.amount, 18) ?? BigInt(0)), BigInt(0))
  const empty = wallet.balances !== null && dollars === BigInt(0) && (!wallet.native || (toUnits(wallet.native.amount, 18) ?? BigInt(0)) === BigInt(0))
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{name}&apos;s wallet</span>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <span className="font-mono">{shortAddress(wallet.address)}</span>
          <CopyButton text={wallet.address} label="Copy address" />
        </span>
      </div>
      {wallet.balances === null ? (
        <p className="text-sm text-muted-foreground">The balances could not be read right now. Please try again later.</p>
      ) : (
        <>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-col">
              <RollingAmount className="text-[40px] leading-tight font-medium tracking-tight" text={`$${formatAmount(fromUnits(dollars, 18))}`} />
              <span className="mt-1 text-sm text-muted-foreground">in dollar stablecoins</span>
            </div>
            {!adding ? (
              <Button variant={empty ? "default" : "outline"} className="w-full md:w-auto" onClick={() => setAdding(true)}><PlusIcon /> Add funds</Button>
            ) : null}
          </div>
          <div className="flex flex-col">
            {wallet.balances.map((b) => (
              <AssetRow key={b.symbol} symbol={b.symbol} label={b.symbol} amount={b.amount} />
            ))}
            {wallet.native ? <AssetRow symbol={wallet.native.symbol} label={`${wallet.native.symbol}, for network fees`} amount={wallet.native.amount} /> : null}
          </div>
          {empty ? <p className="text-sm text-muted-foreground">{name} can&apos;t pay for anything until the wallet holds some USDC or EURC.</p> : null}
        </>
      )}
      {adding ? <FundFromWallet to={wallet.address as Address} defaultSymbol="USDC" onSent={() => setAdding(false)} /> : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a className="rounded-sm text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus" href={wallet.explorer} target="_blank" rel="noreferrer">View on Explorer</a>
      </div>
      <p className="text-sm text-muted-foreground">Or send stablecoins to this address from any wallet. The account is yours, and deleting {name} never locks it.</p>
    </Card>
  )
}

function AssetRow({ symbol, label, amount }: { symbol: string; label: string; amount: string }) {
  return (
    <div className="flex min-h-[34px] items-center justify-between gap-4 text-sm">
      <span className="flex items-center gap-2.5"><Logo src={assetLogo(symbol)} label={symbol} />{label}</span>
      {/* The unit after the number, quieter, so a row never reads as a bare number (Ancung, 5 Dec 2026). */}
      <span className="text-right font-medium tabular-nums">{formatAmount(amount)} <span className="font-normal text-muted-foreground">{symbol}</span></span>
    </div>
  )
}

function SessionCard({ mindId, name, wallet, readOnly, onRegrant }: { mindId: string; name: string; wallet: ApiWallet; readOnly: boolean; onRegrant: () => void }) {
  const info = useChainInfo()
  const queryClient = useQueryClient()
  const owner = useOwnerWrite()
  const payments = usePayments(mindId, 50).data
  const today = payments ? spentToday(payments) : []
  const [busy, setBusy] = useState(false)
  // Change limits: the daily caps and the review amount are backend checks, so saving them needs no signature.
  const [editing, setEditing] = useState<Record<string, string> | null>(null)
  const [review, setReview] = useState("")
  const [saving, setSaving] = useState(false)
  // The guard test: the Mind's role tries a call that is not on the list, and the account rejects it on chain.
  const [guard, setGuard] = useState<GuardTestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const s = wallet.session
  const reviewAt = Object.values(s.reviewOver ?? {})[0]

  const testGuard = async () => {
    setTesting(true)
    try {
      setGuard(await walletApi.guardTest(mindId))
    } catch (err) {
      const description = isApiCode(err, "guard_test_rate_limited") ? `One test a minute. Try again in ${String(err.details.retryAfterSec ?? 60)} s.`
        : isApiCode(err, "guard_not_enforced") ? "The call was not rejected. Revoke the role and tell us."
          : "Nothing was sent. Please try again later."
      toast.error("Could not run the guard test", { description })
    } finally {
      setTesting(false)
    }
  }

  const revoke = async () => {
    if (!info) return
    setBusy(true)
    try {
      const { config, account } = await owner()
      await revokeMindRole(config, { mindId, owner: account })
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      toast.success("Role revoked", { description: `${name} can no longer spend from the account.` })
    } catch (err) {
      console.error("revoke failed", err)
      const description = isApiCode(err, "not_account_owner") ? "Sign in with the wallet that owns the account. Nothing was changed."
        : isApiCode(err, "setup_step_failed") ? `The account did not take the revoke: ${String(err.details.reason ?? "no reason given")}. The role is still active.`
          : ownerWalletError(err, info.name) || undefined
      toast.error("Could not revoke the role", { description })
    } finally {
      setBusy(false)
    }
  }

  const startEdit = () => {
    setEditing(Object.fromEntries(s.spendCaps.map((c) => [c.symbol, c.limit])))
    setReview(reviewAt ?? "")
  }
  const valid = editing ? Object.values(editing).every((v) => toUnits(v.trim(), 6) !== null) && (review.trim() === "" || toUnits(review.trim(), 6) !== null) : false
  const save = async () => {
    if (!editing || !valid) return
    setSaving(true)
    try {
      const caps = Object.entries(editing).map(([symbol, limit]) => ({ symbol, limit: limit.trim() }))
      const over = review.trim() ? Object.fromEntries(s.spendCaps.map((c) => [c.symbol, review.trim()])) : undefined
      await walletApi.setCaps(mindId, { caps, ...(over ? { reviewOver: over } : {}) })
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      setEditing(null)
      toast.success("Limits saved", { description: `HelloPie checks ${name}'s payments against them from now on.` })
    } catch (err) {
      toast.error("Could not save the limits", { description: isApiCode(err, "invalid_body", "invalid_amount") ? "Use amounts with at most 6 decimals. No changes were made." : "No changes were made. Please try again later." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{name}&apos;s role</h2>
        {!sessionActive(wallet) ? <Badge variant="destructive">Revoked</Badge> : <Badge variant="success">Active</Badge>}
      </div>
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-medium">Most it may spend per day</p>
        {s.spendCaps.length === 0 ? <p className="text-muted-foreground">Nothing: this role cannot spend.</p> : null}
        {s.spendCaps.map((c) => {
          // The backend's last-24 h spend (what it checks the cap against); the day's sent payments only as a fallback.
          const spent = c.spent !== undefined ? { total: c.spent } : today.find((t) => t.token === c.symbol)
          return editing ? (
            <div key={`${c.symbol}${c.period}`} className="flex items-center gap-3">
              <Logo src={assetLogo(c.symbol)} label={c.symbol} />
              <span className="w-12 shrink-0">{c.symbol}</span>
              <Input inputMode="decimal" className="w-28" value={editing[c.symbol] ?? ""} onChange={(e) => setEditing({ ...editing, [c.symbol]: e.target.value })} aria-label={`${c.symbol} per day`} />
              <span className="text-muted-foreground">per day</span>
            </div>
          ) : (
            <div key={`${c.symbol}${c.period}`} className="flex justify-between">
              <span>{formatAmount(c.limit)} {c.symbol} a {c.period}</span>
              <span className="text-muted-foreground">{c.spent !== undefined ? `${formatAmount(c.spent)} used in 24 h` : spent ? `${formatAmount(spent.total)} sent today` : "none sent today"}</span>
            </div>
          )
        })}
        {editing ? (
          <div className="flex items-center gap-2">
            <span>Ask me first above</span>
            <Input inputMode="decimal" className="w-20" value={review} onChange={(e) => setReview(e.target.value)} aria-label="Ask me first above" />
            <span className="text-muted-foreground">per payment</span>
          </div>
        ) : reviewAt ? (
          <p className="text-muted-foreground">Payments above {formatAmount(reviewAt)} wait for your approval below.</p>
        ) : null}
        <p className="mt-2 font-medium">It may only call</p>
        <ul className="list-disc pl-5 text-muted-foreground">{s.allowedContracts.map((c, i) => <li key={`${c.to}${i}`}>{c.label ?? (c.to ? shortAddress(c.to) : c.signature)}{c.label && c.signature ? `: ${c.signature.split("(")[0]}` : ""}</li>)}</ul>
        <p className="mt-2 text-muted-foreground">{!sessionActive(wallet) ? "Revoked. " : ""}The account enforces the contract list on chain, so not even a fooled Mind can call anything else. The daily caps and the review amount are checked by HelloPie&apos;s backend before it sends a payment.</p>
        {guard ? (
          <p className="text-muted-foreground" role="status">
            <ShieldCheckIcon className="mr-1 inline size-4 align-[-3px] text-foreground" />
            {guardTestLine(guard)}.{" "}
            <a className="underline" href={guard.explorer} target="_blank" rel="noreferrer">View on Explorer</a>
          </p>
        ) : null}
      </div>
      {!readOnly ? (
        !sessionActive(wallet) ? <Button onClick={onRegrant}>Grant the role again</Button> : editing ? (
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
            <Button className="flex-1" disabled={saving || !valid} onClick={() => void save()}>{saving ? "Saving…" : "Save limits"}</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button variant="outline" onClick={startEdit}>Change limits</Button>
            <Button variant="outline" disabled={testing} onClick={() => void testGuard()}>{testing ? "Sending the test…" : "Test the on-chain guard"}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void revoke()}><CircleSlashIcon /> {busy ? "Confirm in your wallet…" : "Revoke role"}</Button>
          </div>
        )
      ) : null}
    </Card>
  )
}

function IdentityCard({ mindId, name, readOnly, walletAddress }: { mindId: string; name: string; readOnly: boolean; walletAddress: string }) {
  const queryClient = useQueryClient()
  const key = ["minds", mindId, "identity"]
  const q = useQuery({ queryKey: key, queryFn: () => identityApi.get(mindId) })
  const info = useChainInfo()
  // "Register now" opens RegisterIdentity in place: one transaction from the owner's wallet.
  const [registering, setRegistering] = useState(false)
  // The ENS name: `<mind>.<owner>.<parent>`; HelloPie's ENS key creates it on Ethereum Sepolia, no signature needed.
  const [ownerLabel, setOwnerLabel] = useState("")
  const [mindLabel, setMindLabel] = useState(name.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 32))
  const [naming, setNaming] = useState(false)
  const id = q.data
  const parent = info?.ens?.parent ?? "hellopie.eth"
  const label = /^[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/
  const createName = async () => {
    setNaming(true)
    try {
      await identityApi.createEns(mindId, { ownerLabel: ownerLabel.trim().toLowerCase(), mindLabel: mindLabel.trim().toLowerCase() })
      await queryClient.invalidateQueries({ queryKey: key })
      toast.success("ENS name created", { description: `${mindLabel}.${ownerLabel}.${parent}` })
    } catch (err) {
      const description = isApiCode(err, "ens_label_taken") ? `"${String(err.details.label ?? "")}" is taken. Pick another name.`
        : isApiCode(err, "ens_owner_label_fixed") ? `Your names already end in ${String(err.details.label ?? "")}.${parent}. Use that.`
          : isApiCode(err, "invalid_ens_label") ? "Use 3 to 32 characters: a to z, 0 to 9 and inner hyphens."
            : isApiCode(err, "ens_name_exists") ? `${name} already has a name.`
              // A 5xx or a dropped connection can come after the transactions were sent (they take about a minute),
              // so the name may exist: never claim nothing changed, and read the identity again below.
              : err instanceof ApiError && err.status < 500 ? "No changes were made. Please try again later."
                : "The request did not finish. The name may still be created; this card shows it once it is."
      toast.error("Could not create the ENS name", { description })
      void queryClient.invalidateQueries({ queryKey: key })
    } finally {
      setNaming(false)
    }
  }
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">{name}&apos;s identity</h2>
      {!id ? <Skeleton className="h-20 w-full" /> : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex items-start gap-3">
            <BadgeCheckIcon className={cn("mt-0.5 size-4 shrink-0", id.erc8004 ? "text-success" : "text-muted-foreground")} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">ERC-8004 agent {id.erc8004 ? `#${id.erc8004.agentId}` : ""}</p>
              <p className="text-muted-foreground">{id.erc8004 ? <>Held by you. {id.erc8004.url ? <a className="underline" href={id.erc8004.url} target="_blank" rel="noreferrer">View</a> : null}</> : "Not registered yet. It lists " + name + " as an agent in the public registry."}</p>
              {!id.erc8004 && !readOnly ? (
                registering ? <div className="mt-3"><RegisterIdentity mindId={mindId} mindName={name} account={walletAddress} onDone={() => setRegistering(false)} /></div>
                  : <Button variant="outline" size="sm" className="mt-2" onClick={() => setRegistering(true)}><WalletIcon /> Register now</Button>
              ) : null}
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheckIcon className={cn("mt-0.5 size-4 shrink-0", id.ens ? "text-success" : "text-muted-foreground")} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">ENS name</p>
              {id.ens ? (
                <div className="flex flex-col gap-1">
                  <p className="break-all">{id.ens.name}</p>
                  <p className="text-muted-foreground">Its records name {name}&apos;s account{id.erc8004 ? " and ERC-8004 id" : ""}, so other agents can find and check it. <a className="underline" href={id.ens.app} target="_blank" rel="noreferrer">View</a></p>
                </div>
              ) : (
                <>
                  <p className="text-muted-foreground">Give {name} a name on ENS ({info?.ens ? "Ethereum Sepolia" : "Ethereum"}) whose records point to its account, so other agents can find it by name.</p>
                  {!readOnly && info?.features.ens ? (
                    <div className="mt-2 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <Input aria-label="Name for this Mind" className="w-28" value={mindLabel} onChange={(e) => setMindLabel(e.target.value)} />
                        <span>.</span>
                        <Input aria-label="Your name" placeholder="you" className="w-24" value={ownerLabel} onChange={(e) => setOwnerLabel(e.target.value)} />
                        <span className="text-muted-foreground">.{parent}</span>
                      </div>
                      <Button className="self-start" variant="outline" size="sm" disabled={naming || !label.test(mindLabel.trim().toLowerCase()) || !label.test(ownerLabel.trim().toLowerCase())} onClick={() => void createName()}>{naming ? "Creating…" : "Create ENS name"}</Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}

const TONE = {
  sent: { icon: CheckIcon, dot: "bg-success-soft text-success", badge: "success" as const, amount: "text-foreground" },
  blocked: { icon: CircleSlashIcon, dot: "bg-danger-soft text-danger", badge: "destructive" as const, amount: "text-muted-foreground" },
  failed: { icon: XIcon, dot: "bg-muted text-muted-foreground", badge: "neutral" as const, amount: "text-muted-foreground" },
  waiting: { icon: HourglassIcon, dot: "bg-warning-soft text-warning", badge: "warning" as const, amount: "text-foreground" },
}

// "csv" for any tool; "xlsx" for Excel on any locale (a comma CSV opens in one column on a comma-decimal locale, #298).
async function downloadPayments(mindId: string, kind: "csv" | "xlsx") {
  const failed = `Could not download the ${kind === "csv" ? "CSV" : "Excel file"}. Try again.`
  try {
    const res = await fetch(apiUrl(`/minds/${encodeURIComponent(mindId)}/payments.${kind}`), { credentials: "include" })
    if (!res.ok) throw new Error(res.status === 401 ? "Your session ended. Sign in again to download." : failed)
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `hellopie-payments.${kind}`
    const url = URL.createObjectURL(await res.blob())
    const a = Object.assign(document.createElement("a"), { href: url, download: name })
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.error(e instanceof Error && e.name !== "TypeError" ? e.message : failed)
  }
}

/**
 * Review before settle: a payment over the review amount waits on chain as a time-locked request. Approve settles it,
 * Cancel closes it; each is one signature from the owner's wallet that HelloPie's relayer sends.
 */
function ReviewButtons({ mindId, payment }: { mindId: string; payment: ApiPayment }) {
  const info = useChainInfo()
  const owner = useOwnerWrite()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null)
  const decide = async (decision: "approve" | "cancel") => {
    if (!info) return
    setBusy(decision)
    try {
      const { config, account } = await owner()
      await decidePayment(config, { mindId, owner: account, paymentId: payment.paymentId, decision })
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      toast.success(decision === "approve" ? "Payment sent" : "Payment canceled", { description: `${payment.amount} ${payment.token} to ${shortAddress(payment.to)}.` })
    } catch (err) {
      const description = isApiCode(err, "not_pending_review") ? "It was already answered." : isApiCode(err, "review_failed") ? `The account did not take it: ${String(err.details.reason ?? "no reason given")}. Nothing was changed.` : ownerWalletError(err, info.name) || undefined
      toast.error(decision === "approve" ? "Could not approve the payment" : "Could not cancel the payment", { description })
      await queryClient.invalidateQueries({ queryKey: mindKeys.payments(mindId) })
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="mt-2 flex gap-2">
      <Button size="sm" disabled={busy !== null} onClick={() => void decide("approve")}>{busy === "approve" ? <Spinner /> : <PenLineIcon />} Approve</Button>
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void decide("cancel")}>{busy === "cancel" ? <Spinner /> : <XIcon />} Cancel</Button>
    </div>
  )
}

function Activity({ mindId, name, readOnly }: { mindId: string; name: string; readOnly: boolean }) {
  const info = useChainInfo()
  const { data: payments, isPending, isError } = usePayments(mindId, 50)
  const [filter, setFilter] = useState<ActivityFilter>("all")
  const list = payments ? filterActivity(payments, filter).slice(0, 10) : []
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Recent activity</h2>
        {payments?.length ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => void downloadPayments(mindId, "csv")}><FileDownIcon className="size-4" /> Download CSV</Button>
            <Button variant="outline" size="sm" onClick={() => void downloadPayments(mindId, "xlsx")}><FileSpreadsheetIcon className="size-4" /> Excel</Button>
          </div>
        ) : null}
      </div>
      {isPending ? <Skeleton className="h-40 w-full" /> : isError ? <p className="text-[13px] text-muted-foreground">Could not load the activity.</p> : !payments?.length ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p className="text-[15px] font-semibold">No transactions yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">When {name} pays someone, buys from an agent, or your limits stop a payment, it shows up here.</p>
        </div>
      ) : (
        <>
          <Tabs value={filter} onValueChange={(v) => setFilter(v as ActivityFilter)}>
            <TabsList className="w-full border border-border">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="sent">Sent</TabsTrigger>
              <TabsTrigger value="blocked">Blocked</TabsTrigger>
            </TabsList>
          </Tabs>
          {list.length === 0 ? <p className="py-4 text-center text-[13px] text-muted-foreground">{filter === "blocked" ? "No blocked payments." : "No payments sent yet."}</p> : (
            <ul className="flex flex-col">
              {list.map((p) => {
                const line = activityLine(p, undefined, info?.contracts?.credits)
                const tone = TONE[line.tone]
                const Icon = tone.icon
                const href = p.explorer ?? (p.txHash && info ? `${info.explorer}/tx/${p.txHash}` : undefined)
                return (
                  <li key={p.paymentId} className="flex items-start gap-3 py-3">
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", tone.dot)}><Icon className="size-4" /></span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="truncate text-sm font-medium">{line.title}</p>
                      <p className="text-xs text-muted-foreground">{line.note}{href ? <> <a className="underline" href={href} target="_blank" rel="noreferrer">tx</a></> : null}</p>
                      {needsReview(p) && !readOnly ? <ReviewButtons mindId={mindId} payment={p} /> : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={cn("text-sm font-semibold", tone.amount)}>{line.amount}</span>
                      <Badge variant={tone.badge}>{line.badge}</Badge>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

function Loading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="flex flex-1 flex-col gap-6">
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
      <Skeleton className="h-48 w-full rounded-lg xl:w-[380px]" />
    </div>
  )
}
