# E2E report, 6 Dec 2026 (branch `feat/hellopie-agent-wallets`)

Run on a local stack: Postgres (docker), engine :4100, backend :4000 (`FE_ORIGIN=http://localhost:3005`, `SETTLE_MAX_AGE_MINUTES=1`), web app :3005, landing :3006, status :3007, trust :3008. Port 3000 was taken by another project. Chain: Base Sepolia (84532), ENS on Ethereum Sepolia.

The owner was a fresh test wallet `0x23333ecf37A322F9c95c2C0FC97F220655a9975F`, funded from the dev wallet. A local signer process (kept in the session scratchpad, not in the repo) handled the browser wallet calls. The browser already had a wallet extension that locks `window.ethereum`, so a small page script sent `request` to that signer. No FE code was changed for this. The owner's real accounts were not used.

Screenshots are in the session scratchpad under `e2e/shots/` (`screenshot-…-0.jpg` to `-56.jpg`, in the order taken). Every transaction hash is also in `docs/proofs.md` §5.

## Result per step

| # | Step | Result |
|---|---|---|
| 1 | Landing | PASS, with issues (below) |
| 2 | App, wallet connect, SIWE | PASS |
| 3 | Mind template and name | PASS |
| 4 | Credits top-up and pay as you go | PASS |
| 5 | Skills | PASS, one skill unusable on Base Sepolia |
| 6 | Composio connectors | PARTIAL: stops at Google sign-in, which needs Axel |
| 7 | NEAR AI chat (streaming, TEE badge, proof) | PASS |
| 8 | Mind wallet (Bloxchain) | PASS, except the on-chain rejection, which was not shown in the UI |
| 9 | ERC-8004 and ENS | PASS (after a fix) |
| 10 | CSV/XLSX export, status page, trust page | PASS |

### 1. Landing (:3006)
- In-page anchors, zoom and reset, and the template links (`/minds/new?template=…`) work. "Open app" goes to the app.
- Issue: the logo wordmark draws the earlier brand name, not "HelloPie". The SVG path is in `apps/landing/components/Logo.tsx`, `apps/fe/public/logo/hellopie-logo-{light,dark}.svg`, `apps/docs/logo/*` and `design/logo/*`, at viewBox `18 34 933 196`, translate(280.3 202.4). It shows in the landing nav and the app sidebar (see any app screenshot). Not fixed: it needs new glyph paths from Geist, and `design/` belongs to Nabil.
- Issue: `https://github.com/Lexirieru/hellopie` gives 404 to visitors, because the repo is private.
- Issue: `docs.`, `status.` and `trust.hellopie.xyz` have no DNS.
- Issue: `x.com/hellopieai` does not exist (checked with r.jina.ai).
- The hydration warning in the console comes from a browser extension's injected script, not from repo code.

### 2. App, wallet connect, SIWE
- The WalletConnect button opens the Reown QR modal. Closing the modal logs `{}` as a console error from `src/modules/auth/hooks/useSession.ts:51` (cosmetic).
- The injected wallet connected, and SIWE created user `usr_793d46a5081f5d8b936326f6`.

### 3. Mind template and name
- Created Payments Mind `pennye2e` (`mnd_60326fa9d5deefb665d3af84`). The name rule rejects spaces (2 to 24 letters or numbers, by design).

### 4. Credits top-up and pay as you go
- Topped up 0.3 USDC: approve `0x4af256b0…`, then deposit `0xf0713298…`. Credits showed $0.30.
- The first 5 replies were free (recorded as skipped "free prompt"; the counter went from 5 to 0). The 6th reply left a pending charge of 683 micro-USDC, and the UI showed "$0.000683 waiting to be charged on chain".
- Five `Credits.charge` settlements went on chain from the biller (683, 4898, 7278, 1955 and 8244 micro-USDC; all status 1). One charge of 3915 micro-USDC was still pending at the end, waiting for the next batch.
- Minor: the row label says "Charged within the hour" even with a 1-minute setting.

### 5. Skills
- Added "Hire an agent", opened its page ("What pennye2e is told"), then removed it. The split-bill skill worked in chat (10 USDC split 50/30/20 = 5/3/2).
- Finding: `market_search` fails with "no agent marketplace on Base Sepolia" because `chains/chains.json` base-sepolia `marketplace` is null. The skill is offered but cannot work; the Mind said so honestly.

### 6. Composio connectors
- "Connect Gmail" created a real Composio Connect Link and reached Google's account chooser. I stopped there, as instructed. The status went to "pending", and Cancel returned it to not connected.
- **Needs Axel:** finish one Google OAuth to prove the connected state.

### 7. NEAR AI chat
- Replies stream. Each one shows "Verified via NEAR AI TEE gateway". View proof opens, and TEE Explorer opened a VERIFIED report: https://proof.t16z.com/reports/e14cbee3adb8b8329609be528239035d8e7b4bcd955a84bd78405410e95f4b79
- Asked "What's my ENS name?": the Mind answered `pennye2e.e2etest1206.hellopie.eth` (on Ethereum Sepolia). Screenshot `-41`.

### 8. Mind wallet (Bloxchain governed account)
- **Setup:**
  - Mint `0x7fa50c60…` created account `0x3e176f8d…f7d8`.
  - Guard batch `0xf75b9d67…` used 3,488,639 of 7.3M gas.
  - Role batch `0x195d4749…` used 5,273,016 of 10.1M gas.
  - The role became active. The role card lists the allowed calls as "USDC: transfer", "Uniswap SwapRouter02: exactInputSingle" and so on (after a fix, below).
- **Caps:** set to 0.6 USDC a day and 10 EURC a day, with review above 0.15. Funded the Mind with 0.6 USDC (`0x1dc98632…`).
- **Payment approved in chat:** 0.05 USDC to the recovery address, approved on the chat card, sent in `0x40687722…`. Screenshots `-42`, `-43`.
- **Over the review amount:**
  - Payment A (0.2 USDC) became a time-locked request (`0x7d8d655e…`). The owner approved it in Wallet and it was sent (`0x06946845…`).
  - Payment B (0.2 USDC) became a request (`0xb567d501…`). The owner canceled it (`0x791fc1f7…`) and no money moved.
  - Wallet shows "Needs you" with Approve and Cancel, then Sent or Canceled. Screenshots `-47`, `-48`, `-49`.
  - Bug found and fixed: the chat receipt said "Sent" for a payment that was only held for review (below). Screenshot `-45` is before the fix, `-46` after.
- **Uniswap:** quote, then swap of 0.05 USDC to 0.046796 EURC through the Mind role (`0xfdc6c7dd…`), approved in chat. Screenshot `-51`.
- **Refusals in the UI:**
  - 0.4 USDC with 0.30 left of the cap: the card said "Over your 0.60 USDC a day limit (0.30 left): blocked even if you approve", and the main button became "Change limits first". This is the backend's cap check. Nothing was broadcast. Screenshot `-53`.
  - Declining a 0.04 EURC payment: the reply said nothing was sent. Screenshot `-52`.
- **On-chain rejection (`TargetNotWhitelisted` / `NoPermission`): not shown in the UI.** The Mind's tools only build whitelisted calls, so a normal user cannot reach a non-whitelisted target from the chat. The rejection is proven on chain by the script run in `docs/proofs.md` §1 (WETH `transfer`, tx `0x42ee770b…`), not by this browser run.
- Mind balance at the end: 0.30 USDC and 0.046796 EURC. The Wallet card and the chain agree on 0.30 USDC (`balanceOf`).

### 9. ERC-8004 and ENS
- **ERC-8004:** agent #11075, registered from the owner's wallet (`0x2e07ed11…`).
- **ENS:** `pennye2e.e2etest1206.hellopie.eth` was created (last tx on Ethereum Sepolia: `0xf8846cd8…`).
  - It resolves through the Universal Resolver: addr(coin type 84532) = the governed account, `class` = Agent, `description`, and `agent-endpoint[web]`.
  - `agent-endpoint[mcp]` is empty because `MCP_BASE_URL` is not set in the backend `.env`.
  - `cast resolve-name` does not work for ENSv2.
- Bug found and fixed: the first attempt showed nothing in the UI even though the name was made (below).

### 10. Export, status, trust
- **Export:** `GET …/payments.csv` returned 200 with columns Date, Status, Direction, Amount, Token, Counterparty, Approved by, Transaction hash, Explorer link and Note. It had 3 rows, read before the swap: the 0.05 and 0.2 payments as sent, and payment B as "canceled by the owner (no money moved)".
- `…/payments.xlsx` returned 200, 8,999 bytes, with the OOXML content type and a valid zip header.
- **Status page** (apps/status, pointed at the local backend with `STATUS_API_URL`): "All systems operational". It lists API, engine, NEAR AI chat and embeddings, Base RPC, x402 facilitator, Uniswap quotes, ENS RPC and TEE Explorer, each with latency and uptime. Screenshot `-55`.
- **Trust page** (apps/trust) renders: Overview, scope and controls table, Resources, Subprocessors, FAQ. Its outbound links point at the private GitHub repo and at `*.hellopie.xyz` hosts that have no DNS yet (same issue as step 1). Screenshot `-56`.

## Bugs fixed (not committed)

1. **The ENS name was created but the app showed a 500.**
   - Cause: Next's rewrite proxy times out after 30 s, and creating the name took about 70 s. The UI also never read the identity again after the error.
   - `apps/fe/next.config.js:20-22`: `experimental: { proxyTimeout: 180_000 }`.
   - `apps/fe/src/modules/wallet/components/WalletScreen.tsx` (IdentityCard `createName` catch, about lines 292-300): a 5xx or dropped request now says the name may still be created and refetches the identity. Only a 4xx says "No changes were made".
2. **The role card's allowed calls did not name the function.** `WalletScreen.tsx` (SessionCard list, about line 251) now shows "USDC: transfer" and so on.
3. **A payment held for review read "Sent" in chat.** The tx shown was the time-locked request, not a transfer.
   - `apps/fe/src/modules/chat/components/RunCards.tsx` (`PaymentReceipt`): for `pending_review`, the card shows the badge "Needs your review", a line to approve or cancel in Wallet, and "See the review request on the explorer".
   - `apps/fe/src/modules/chat/data/answer.ts`: the toast says the payment waits for review, with no tx link.
   - New test: `apps/fe/tests/review-payment.test.ts`.
4. `apps/fe/CLAUDE.md` is updated for these three changes.

## Still needs Axel

- One Google OAuth through Composio, to prove a connected app (step 6).
- Deciding whether to show an on-chain `TargetNotWhitelisted` rejection in the UI. Today it is reachable only by script (step 8).
- The logo wordmark that draws the earlier brand name (landing, FE, docs, design).
- Public reachability: the GitHub repo is private, `docs.`, `status.` and `trust.hellopie.xyz` have no DNS, and `x.com/hellopieai` does not exist.
- The `marketplace` entry for base-sepolia in `chains/chains.json`, or hiding "Hire an agent" there.
- `MCP_BASE_URL`, so the ENS `agent-endpoint[mcp]` record gets a value.
- Review and commit of the fixes above. Nothing was committed, pushed or deployed.
