"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckIcon, KeyRoundIcon, PenLineIcon, PlusIcon, WalletIcon, XIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { isAddress, type Address, type Hex } from "viem"
import { useBalance, useEstimateFeesPerGas } from "wagmi"
import { shortAddress } from "@/lib/format"
import { FundFromWallet, tokenLogo } from "@/modules/wallet/components/FundFromWallet"
import { Logo } from "@/modules/credits/components/LogoSelect"
import { mintCost } from "@/modules/wallet/data/grantNeeds"
import { ResponsiveDialog } from "@/components/elements/ResponsiveDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { fromUnits, toUnits } from "@/lib/amount"
import { isApiCode } from "@/lib/api"
import { mindKeys } from "@/lib/queryKeys"
import { useChainInfo } from "@/providers/WalletProvider"
import { useSession } from "@/modules/auth/hooks/useSession"
import { useOwnerWrite } from "@/modules/credits/components/TopUpPanel"
import { mintAccount, recoveryProblem, signTypedPayload } from "@/modules/wallet/bloxchain"
import { RegisterIdentity } from "@/modules/wallet/components/RegisterIdentity"
import { SetupStepper, type SetupStep } from "@/modules/wallet/components/SetupStepper"
import { Spinner } from "@/components/elements/Spinner"
import { identityApi, walletApi, type SetupAnswer, type SetupStepPayload } from "@/modules/wallet/api"
import { ownerWalletError } from "@/modules/wallet/data/ownerWalletError"

type Step = "account" | "allow" | "role" | "working" | "identity" | "done"

// The dialog's inner steps on the four-step stepper ("working" is a signature in progress, shown on the step it came from).
const STEPPER: Record<Exclude<Step, "working">, SetupStep> = { account: "account", allow: "allow", role: "role", identity: "identity", done: "done" }

type Limit = { symbol: string; decimals: number; on: boolean; amount: string; added?: boolean }

/** Plain words for the backend's and the wallet's errors; the details stay out of the owner's way. */
function why(err: unknown, network: string): string {
  if (isApiCode(err, "not_account_owner")) return "That account is owned by another wallet. Sign in with the wallet that owns it, or create a new account."
  if (isApiCode(err, "not_an_official_account")) return "That address is not an account made by Bloxchain's official factory, so HelloPie can't use it."
  if (isApiCode(err, "broadcaster_missing")) return "That account doesn't have HelloPie's relayer as its broadcaster, so HelloPie can't send for it. Create a new account here."
  if (isApiCode(err, "plan_first", "no_pending_step")) return "The setup was interrupted. Close this window and start again; nothing was lost."
  if (isApiCode(err, "bloxchain_not_configured", "broadcaster_not_configured")) return "HelloPie can't set up wallets right now. Please try again later."
  if (isApiCode(err, "setup_step_failed")) return `The account did not take this step: ${String(err.details.reason ?? "no reason given")}. Nothing was changed.`
  if (isApiCode(err, "invalid_amount", "invalid_body")) return "One of the amounts is not valid. Use a number with at most 6 decimals."
  return ownerWalletError(err, network) || "The step did not go through. Please try again."
}

/**
 * Connect a wallet for a Mind (a Bloxchain governed account): the owner creates the account from their own wallet
 * (BasicFactory.cloneBlox, with HelloPie's relayer as broadcaster and a recovery address they pick), signs the guard
 * batch that allows only the Mind's contracts, sets the daily caps, and signs the role batch that gives the Mind's key
 * its HELLOPIE_MIND role. The backend relays both signatures and checks the account on chain before it uses it.
 */
export function ConnectWalletDialog({ mindId, mindName, open, onOpenChange, knownAccount }: { mindId: string; mindName: string; open: boolean; onOpenChange: (open: boolean) => void; knownAccount?: string | null }) {
  const info = useChainInfo()
  const queryClient = useQueryClient()
  const owner = useOwnerWrite()
  const from = useSession().data?.address as Address | undefined
  const [step, setStep] = useState<Step>("account")
  const [back, setBack] = useState<Exclude<Step, "working">>("account")
  const [account, setAccount] = useState<string | null>(null)
  const [pending, setPending] = useState<SetupStepPayload | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState("")
  const [recovery, setRecovery] = useState("")
  const [existing, setExisting] = useState(false)
  const [typed, setTyped] = useState("")
  // Daily caps the owner picks (a switch per stablecoin and "Add asset"); starts from the backend's recommendation.
  const [limits, setLimits] = useState<Limit[] | null>(null)
  const [reviewOver, setReviewOver] = useState<string | null>(null)

  const plan = useQuery({ queryKey: [...mindKeys.wallet(mindId), "plan"], queryFn: () => walletApi.plan(mindId), enabled: open, retry: false, staleTime: 60_000 })
  const balance = useBalance({ address: from, query: { enabled: Boolean(from && open), refetchInterval: 6000 } })
  const fees = useEstimateFeesPerGas({ query: { enabled: open } })
  const cost = mintCost(plan.data?.mint.sendGasLimit, fees.data?.maxFeePerGas ?? fees.data?.gasPrice)
  const enough = balance.data && cost !== null ? balance.data.value >= cost : false

  // Every asset the owner may cap: the chain's stablecoins (USDC, EURC).
  const assets = useMemo(() => (info ? info.stablecoins.map((t) => ({ symbol: t.symbol, decimals: t.decimals })) : []), [info])
  const rows: Limit[] = useMemo(() => {
    if (limits) return limits
    return (plan.data?.permissions.caps ?? []).map((c) => {
      const decimals = assets.find((a) => a.symbol === c.symbol)?.decimals ?? 6
      return { symbol: c.symbol, decimals, on: BigInt(c.limit) > BigInt(0), amount: fromUnits(BigInt(c.limit), decimals) }
    })
  }, [limits, plan.data, assets])
  const editRows = (f: (r: Limit[]) => Limit[]) => setLimits(f(rows))
  const addable = assets.filter((a) => !rows.some((r) => r.symbol === a.symbol))
  const review = reviewOver ?? (() => {
    const first = Object.entries(plan.data?.permissions.reviewOver ?? {})[0]
    if (!first) return ""
    return fromUnits(BigInt(first[1]), assets.find((a) => a.symbol === first[0])?.decimals ?? 6)
  })()
  const capsValid = rows.every((r) => !r.on || toUnits(r.amount, Math.min(6, r.decimals)) !== null) && (review === "" || toUnits(review, 6) !== null)

  const recoveryWhy = recoveryProblem(recovery, from, plan.data?.mint.broadcaster)
  const resumable = plan.data?.account ?? (knownAccount && isAddress(knownAccount) ? knownAccount : null)

  if (!info) return null
  const network = info.name

  /** Moves to the step the backend's answer asks for. */
  const follow = async (answer: SetupAnswer) => {
    if (answer.done) {
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      // A Mind that already holds an ERC-8004 identity skips the optional step (Ancung, 5 Dec 2026).
      const known = await identityApi.get(mindId).catch(() => null)
      setPending(null)
      setStep(known?.erc8004 ? "done" : "identity")
      return
    }
    setPending(answer.step)
    setStep(answer.step.kind === "guard" ? "allow" : "role")
  }

  const withAccount = async (address: string) => {
    setBusy(true)
    setError(null)
    try {
      setAccount(address)
      await follow(await walletApi.setup(mindId, address))
    } catch (err) {
      setError(why(err, network))
    } finally {
      setBusy(false)
    }
  }

  const create = async () => {
    if (!plan.data || recoveryWhy) return
    setBusy(true)
    setError(null)
    setBack("account")
    setStep("working")
    try {
      const { config, account: me } = await owner()
      setStatus("Confirm in your wallet")
      const minted = await mintAccount(config, { owner: me, plan: plan.data, recovery: recovery.trim() as Address, dataSuffix: (info.attribution.dataSuffix ?? undefined) as Hex | undefined })
      setStatus("Checking the new account")
      setAccount(minted.account)
      await follow(await walletApi.setup(mindId, minted.account))
    } catch (err) {
      setError(why(err, network))
      setStep("account")
    } finally {
      setBusy(false)
    }
  }

  /** Signs the step waiting (guard or role) and sends it; for the role, the caps are saved first. */
  const sign = async (at: "allow" | "role") => {
    if (!pending) return
    setError(null)
    setBack(at)
    setStep("working")
    try {
      if (at === "role") {
        setStatus("Saving the limits")
        const caps = rows.map((r) => ({ symbol: r.symbol, limit: r.on ? r.amount.trim() || "0" : "0" }))
        const over = review.trim() ? Object.fromEntries(rows.map((r) => [r.symbol, review.trim()])) : undefined
        await walletApi.setCaps(mindId, { caps, ...(over ? { reviewOver: over } : {}) })
      }
      const { config, account: me } = await owner()
      setStatus("Sign in your wallet")
      const signature = await signTypedPayload(config, me, pending.typedData)
      setStatus("Sending it to the account")
      await follow((await walletApi.submitSetup(mindId, signature)).next)
    } catch (err) {
      setError(why(err, network))
      setStep(at)
    }
  }

  const close = (next: boolean) => {
    if (!next && step === "working") return
    onOpenChange(next)
    if (!next) {
      setStep("account")
      setError(null)
      setPending(null)
      setExisting(false)
    }
  }

  const native = info.nativeSymbol
  const roleWords = `${mindName}'s key can only reach the contracts listed below; the account refuses anything else on chain, even if ${mindName} is fooled. The daily caps and the review amount are checked by HelloPie before it sends (Bloxchain has no on-chain amount limits).`
  const shown: Exclude<Step, "working"> = step === "working" ? back : step
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      top={<SetupStepper current={STEPPER[shown]} />}
      title={shown === "done" ? "Wallet connected" : shown === "identity" ? `Register ${mindName}'s identity` : `Connect a wallet for ${mindName}`}
      description={
        shown === "account" ? `${mindName} acts from a Bloxchain governed account on ${network} that your wallet owns. HelloPie's relayer pays its gas; ${mindName} only gets a role with the limits you set, which you can revoke at any time.`
          : shown === "allow" ? `Allow only the contracts ${mindName} needs. One signature from your wallet; HelloPie's relayer sends it and pays the gas.`
            : shown === "role" ? roleWords
              : shown === "identity" ? `${mindName} can now pay inside the limits you set. This last step is optional: it lists ${mindName} in the public ERC-8004 registry as an agent, so services can look it up.`
                : `${mindName} can pay, convert and top up your credits inside these limits. Revoke its role from Wallet at any time.`
      }
      footer={
        step === "account" ? (
          // Stacked full width, the main one on top: side by side the two labels broke onto two lines (Ancung, 5 Dec).
          <div className="flex w-full flex-col gap-3">
            {existing ? (
              <Button disabled={busy || !isAddress(typed.trim())} onClick={() => void withAccount(typed.trim())}>{busy ? <Spinner /> : <KeyRoundIcon />} Continue with this account</Button>
            ) : (
              <Button disabled={busy || !plan.data || Boolean(recoveryWhy) || !enough} onClick={() => void create()}>{busy || plan.isPending ? <Spinner /> : <WalletIcon />} {!plan.data ? "Getting things ready" : !enough && cost !== null && balance.data ? "Add funds first" : "Create the account"}</Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => { setError(null); setExisting((e) => !e) }}><KeyRoundIcon /> {existing ? "Create a new account instead" : "Use an account I made"}</Button>
          </div>
        ) : step === "allow" ? (
          <Button disabled={!pending} onClick={() => void sign("allow")}><PenLineIcon /> Sign to allow</Button>
        ) : step === "role" ? (
          <Button disabled={!pending || !capsValid || rows.every((r) => !r.on)} onClick={() => void sign("role")}><PenLineIcon /> Sign to give the role</Button>
        ) : step === "working" ? (
          // The step in progress: the spinner sits in the button that started it, with what it waits for.
          <Button disabled className="w-full"><Spinner /> {status}</Button>
        ) : step === "identity" ? (
          // Full width like the dialog's Register button above it, so the two choices read as equals (Ancung, 5 Dec).
          <Button variant="outline" className="w-full" onClick={() => setStep("done")}>Skip for now</Button>
        ) : step === "done" ? (
          <Button onClick={() => close(false)}><CheckIcon /> Done</Button>
        ) : null
      }
    >
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {plan.isError ? <p className="text-sm text-destructive">{why(plan.error, network)}</p> : null}
      {step === "account" && resumable && !existing ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">An account set up for {mindName} before:</p>
          <Button variant="outline" className="justify-start" disabled={busy} onClick={() => void withAccount(resumable)}>
            <KeyRoundIcon /> Continue with <span className="font-mono">{shortAddress(resumable)}</span>
          </Button>
        </div>
      ) : null}
      {step === "account" && existing ? (
        <div className="flex flex-col gap-2 text-sm">
          <Label htmlFor="account">Your governed account</Label>
          <Input id="account" className="font-mono" placeholder="0x…" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <p className="text-muted-foreground">An account from Bloxchain&apos;s official factory that the wallet you signed in with owns, with HelloPie&apos;s relayer as its broadcaster.</p>
        </div>
      ) : null}
      {step === "account" && !existing ? (
        <div className="flex flex-col gap-3 text-sm">
          <ul className="flex flex-col gap-1.5">
            <li className="flex items-start gap-2">
              {enough ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />}
              <span>
                {native} in your wallet for creating the account (the only fee you pay): <strong>{balance.data ? fromUnits(balance.data.value, 18).slice(0, 8) : "…"}</strong>
                {cost !== null ? <> of up to <strong>{fromUnits(cost, 18).slice(0, 8)}</strong> needed</> : null}
              </span>
            </li>
          </ul>
          <div className="flex flex-col gap-2">
            <Label htmlFor="recovery">Recovery address</Label>
            <Input id="recovery" className="font-mono" placeholder="0x…" value={recovery} onChange={(e) => setRecovery(e.target.value)} />
            <p className="text-muted-foreground">{recovery && recoveryWhy ? recoveryWhy : "Another address you control (a second wallet or a hardware wallet). It can recover the account if you lose access to this one."}</p>
          </div>
          {cost !== null && balance.data && !enough ? (
            <p className="text-muted-foreground">Add a little {native} to the wallet you signed in with. {info.faucet ? <>On {network} you can get test {native} from the <a className="underline" href={info.faucet} target="_blank" rel="noreferrer">faucet</a>.</> : null}</p>
          ) : null}
        </div>
      ) : null}
      {step === "allow" && plan.data ? (
        <div className="flex flex-col gap-3 text-sm">
          {account ? <p className="text-muted-foreground">Account <span className="font-mono">{shortAddress(account)}</span></p> : null}
          <div className="flex flex-col gap-1">
            <p className="font-medium">It may only call</p>
            <ul className="list-disc pl-5 text-muted-foreground">{plan.data.whitelist.map((w) => <li key={`${w.target}${w.selector}`}>{w.label}: {w.what}</li>)}</ul>
          </div>
        </div>
      ) : null}
      {step === "identity" ? <RegisterIdentity mindId={mindId} mindName={mindName} account={account} onDone={() => setStep("done")} /> : null}
      {step === "done" && account ? (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted-foreground">Optional: send {mindName} the stablecoins it will pay with. You can also do this later from Wallet.</p>
          <FundFromWallet to={account as Address} defaultSymbol="USDC" />
        </div>
      ) : null}
      {step === "role" && plan.data ? (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-2">
            <p className="font-medium">Most it may spend per day</p>
            {rows.map((r) => (
              <div key={r.symbol} className={`flex items-center gap-3 ${r.on ? "" : "opacity-60"}`}>
                <Switch checked={r.on} onCheckedChange={(on) => editRows((rs) => rs.map((x) => (x.symbol === r.symbol ? { ...x, on } : x)))} aria-label={`Let ${mindName} spend ${r.symbol}`} />
                <Logo src={tokenLogo(r.symbol)} label={r.symbol} />
                <span className="w-16 shrink-0">{r.symbol}</span>
                <Input inputMode="decimal" className="w-28" disabled={!r.on} value={r.amount} onChange={(e) => editRows((rs) => rs.map((x) => (x.symbol === r.symbol ? { ...x, amount: e.target.value } : x)))} aria-label={`${r.symbol} per day`} />
                <span className="text-muted-foreground">per day</span>
                {r.added ? (
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.symbol}`} onClick={() => editRows((rs) => rs.filter((x) => x.symbol !== r.symbol))}><XIcon /></Button>
                ) : null}
              </div>
            ))}
            {addable.length ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-muted-foreground">Add asset:</span>
                {addable.map((a) => (
                  <Button key={a.symbol} size="sm" variant="outline" className="gap-1.5" onClick={() => editRows((rs) => [...rs, { ...a, on: true, amount: "10", added: true }])}>
                    <PlusIcon /> <Logo src={tokenLogo(a.symbol)} label={a.symbol} className="size-4" /> {a.symbol}
                  </Button>
                ))}
              </div>
            ) : null}
            {rows.every((r) => !r.on) ? <p className="text-muted-foreground">With every asset off, {mindName} can&apos;t pay for anything.</p> : null}
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-medium">It may only call</p>
            <ul className="list-disc pl-5 text-muted-foreground">{plan.data.whitelist.map((w) => <li key={`${w.target}${w.selector}`}>{w.label}: {w.what}</li>)}</ul>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="review">Ask me first above</Label>
            <Input id="review" inputMode="decimal" className="w-20" value={review} onChange={(e) => setReviewOver(e.target.value)} />
            <span>per payment</span>
          </div>
          <div>
            <p className="font-medium">Where these limits live</p>
            <p className="text-muted-foreground">The contract list is enforced on chain by your account. The daily caps and the review amount are checked by HelloPie&apos;s backend before it sends anything. A payment above the review amount waits as a time-locked request until you approve or cancel it in Wallet.</p>
          </div>
          {!capsValid ? <p className="text-destructive">Use amounts with at most 6 decimals.</p> : null}
        </div>
      ) : null}
    </ResponsiveDialog>
  )
}
