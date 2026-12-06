# CLAUDE.md — HelloPie (repo root)

Guidance for AI coding agents (Claude Code, Codex, Cursor, …) working in this repo. People: start with `CONTRIBUTING.md` (team, branch and PR flow, checks before a PR). **Every folder has its own `CLAUDE.md`; read the one for the folder you are changing before you start.**

## Keep these files current (required)

**Every folder listed under Layout has a `CLAUDE.md`, and it must describe the folder as it is.** When you change how a folder works (setup, commands, structure, env vars, contracts, routes, conventions, a decision), update that folder's `CLAUDE.md` in the same commit or PR. Update this root file when the change affects the whole repo. A change that leaves a `CLAUDE.md` stale is not done. A new top-level folder gets its own `CLAUDE.md` when it is created.

## What this is

HelloPie is an AI agent ("Mind") platform, now targeting ETHGlobal (Bloxchain, ENS and Uniswap prizes). A Mind has a persona, memory and skills; its model runs on **NEAR AI Cloud private TEE** models (every reply verifiable). Money is on **Base** (Base Sepolia today, Base mainnet later):

- **Sign in** with an EVM wallet (SIWE).
- **Pay as you go** (the OpenRouter model): owners top up prepaid credits with USDC in the `Credits` contract; each reply is charged on chain at NEAR AI's per-model token price plus a markup (`apps/be/src/credits.ts`).
- **Mind wallet** = a **Bloxchain governed account** (a BasicAccount cloned from Bloxchain's BasicFactory). The owner's EOA is the account owner, HelloPie's backend relayer is the broadcaster (pays gas), and a separate address is the recovery. The Mind acts through a request-only custom role (`HELLOPIE_MIND`) that may only call whitelisted targets (USDC, EURC, Uniswap SwapRouter02, Credits) with whitelisted selectors (ERC-20 `transfer`/`approve`, `exactInputSingle`, `Credits.deposit`); anything else is rejected on chain (`TargetNotWhitelisted` / `NoPermission`). Bloxchain has no on-chain amount limits, so **daily caps are enforced by the HelloPie backend before it broadcasts**. Large payments go through review-before-settle: a time-locked request the owner approves or cancels.
- **Identity per Mind**: an ERC-8004 agent id (Base Sepolia identity registry) and an **ENS subname** on Ethereum Sepolia (e.g. `payments.alice.hellopie.eth`) whose text records hold the Mind's MCP endpoint, its ERC-8004 id and the governed account it operates.
- **Agent tools**: stablecoin payments (USDC, EURC), EUR payouts via **Uniswap v3** (USDC/EURC 0.05% pool: quote via QuoterV2, swap via SwapRouter02), LI.FI bridge quotes, x402 purchases, credit top-ups. Every money move waits for the owner's approval.
- **Paid API**: `POST /v1/x402/fx-quote` sells a Uniswap USDC/EURC quote over x402 (facilitator `https://x402.org/facilitator`, network `eip155:84532`, paid in USDC); an optional `x-agent-ens` header names the calling agent.
- **Attribution**: every transaction the product sends carries the ERC-8021 tag `hellopie` (public; also in `.env` as `ATTRIBUTION_TAG` / `ATTRIBUTION_DATA_SUFFIX`).

## Layout

| Folder | What |
|---|---|
| `chains/` | **One per-network config** (`chains.json`: RPC, explorer, stablecoins, Bloxchain, ERC-8004, ENS, x402, Uniswap, bridge) and our ABIs. Multichain = add an entry. |
| `sc/` | Solidity contracts (Foundry, OpenZeppelin 5.7 upgradeable, UUPS): `MindRegistry`, `Credits`. Deploy records in `sc/deployments/`. |
| `engine/` | AI engine: Mastra + NEAR AI Cloud; chain tools in `src/chainTools.ts`. |
| `apps/be` | Backend API: Postgres + pgvector, SIWE, runs/SSE, credits billing, Bloxchain governed accounts (relayer, Mind role, backend caps), x402/Uniswap/LI.FI routes, ERC-8004 + ENS identities, Composio, AgentMail, Telegram. |
| `apps/fe` | Web app: Next.js, wagmi + viem, Credits and Wallet (governed account) screens. |
| `apps/landing` | Landing page. |
| `apps/status` | Status page (reads `GET /v1/status`). |
| `apps/trust` | Trust Center: each safety claim linked to its proof. |
| `apps/docs` | Mintlify docs site. |
| `docs/` | Shared technical docs: `api-contract.md`, `openapi.json`, `security/`. |
| `design/` | Design tokens, screens, Mind characters. |
| `deploy/` | Hosted demo scripts and systemd units; `deploy/vps/` (the API in Docker on a shared VPS, `https://api.hellopie.xyz`) and `deploy/vercel.md` (web apps on Vercel under `hellopie.xyz`), live since 6 Dec. |

Root files for judges: `README.md` (reproduce the core flow, prize tracks), `JUDGE.md` (judge guide), `FEEDBACK.md` (builder feedback for Bloxchain, Uniswap and ENS; the Bloxchain and Uniswap prizes require it at the repo root). `docs/submission.md` is the ETHGlobal submission draft.

## Deployed

**Base Sepolia (84532), deployed 6 Dec 2026**, verified on Basescan; record in `sc/deployments/84532.json` (the backend reads it through `apps/be/src/chain.ts`):

| Contract | Proxy | Implementation |
|---|---|---|
| `MindRegistry` | [`0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB) | [`0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4`](https://sepolia.basescan.org/address/0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4) |
| `Credits` | [`0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc) | [`0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69`](https://sepolia.basescan.org/address/0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69) |

Admin and treasury: the dev deployer `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E`. Biller (`BILLER_ROLE`, key in `apps/be/.env` as `BILLER_PRIVATE_KEY`): `0x5254B868Bc9fF31D4139fB26E1870234161A88C3`. Accepted top-up token: USDC only. Base mainnet: not deployed. The Bloxchain / ENS / Uniswap flow and pay-as-you-go charges have run end to end on Base Sepolia (and ENS on Ethereum Sepolia) on 6 Dec 2026, through the web app and the backend API: `docs/proofs.md` (every tx) and `docs/e2e-report.md` (browser run). Details in `sc/README.md`.

## Stack decisions

- Network: Base Sepolia (84532) for now, Base mainnet (8453) later; native coin ETH; stablecoins USDC and EURC. All chain data comes from `chains/chains.json`; `CHAIN` selects it (`base-sepolia` default).
- Contracts: always upgradeable (UUPS, ERC-7201 storage), deployed and upgraded only through the OpenZeppelin Upgrades scripts, always verified.
- LLM: NEAR AI Cloud through Mastra (`@ai-sdk/openai-compatible` + `includeUsage: true`); only verifiable models get the TEE badge (`engine/CLAUDE.md`).
- Wallets: owner signs in with any injected EVM wallet; the Mind's wallet is a Bloxchain governed account (`@bloxchain/sdk` 2.0.2, `@bloxchain/contracts` 2.0.0). The backend relayer broadcasts and pays gas; amount caps are backend checks, the target/selector whitelist is on chain.
- Identity: ERC-8004 on Base Sepolia (`0x8004A818BFB912233c491871b3d84c89A494BD9e`) plus an ENS subname per Mind on Ethereum Sepolia.
- FX: Uniswap v3 on Base Sepolia (USDC/EURC 0.05%, QuoterV2 + SwapRouter02).
- Packages pinned; do not upgrade without Axel's approval (security fixes included).

## Package manager

**Bun** for every JS/TS folder (`bun install`, `bun run <script>`, `bun.lock` committed, no `package-lock.json`). The engine and backend run on Node ≥ 24.22.1 (`node --import tsx`).

## Local run

```sh
docker compose -p hellopie up -d postgres     # pgvector on :55432
(cd engine && bun run dev)                      # :4100
(cd apps/be && bun run dev)                     # :4000, migrations at start
(cd apps/fe && bun run dev)                     # :3000
```
Keep services light (OrbStack on macOS): run tests sequentially, keep load tests short, `docker compose stop` when done.

## Rules (non-negotiable)

1. **Use data, not assumptions.** "Safe", "done", "X causes Y" need evidence seen in this session (tests, logs, receipts, diffs); otherwise write "not proven yet". Read websites properly (`curl -s "https://r.jina.ai/<url>"`, `llms.txt`, a browser), never conclude a page is empty from one fetch.
2. **Integration and load tests locally before every push/merge**, reported. Tests that cannot run are reported as not run, with the reason.
3. **No push to `main`, merge, PR, deploy, mainnet transaction or hackathon submission without Axel's approval, every time.** Approval for one action does not cover the next. Testnet deploys of contracts also need his go-ahead.
4. **Secrets only in `.env`** (gitignored; each folder has `.env.example` with names only). Never print, log, commit or paste keys. The attribution tag is public and may appear in code and docs.
5. **Every mainnet transaction the product sends carries the ERC-8021 tag** (`walletFor` in `apps/be/src/chain.ts`, the relayer's broadcasts for the governed account, `dataSuffix` in the FE). Untagged mainnet transactions can never be credited.
6. **Never write the banned name** (the word "hello" joined to "near") anywhere: code, docs, commits. Checks that look for it build it from parts.
7. Everything written to GitHub and the repo (code, comments, docs, commits) is in **English**.

## Commits

- **Small commits, one logical step each**, so humans and agents can follow, review or revert one step at a time. Each commit should build and pass its tests.
- Conventional prefixes with a scope: `feat(be): …`, `fix(engine): …`, `test(fe): …`, `docs(sc): …`, `chore(chains): …`. The body says why, and which tests ran with their results.
- Several agents may share one checkout: commit with explicit paths (`git commit -m "…" -- <paths>`), never a bare `git commit` that sweeps someone else's staged files.

## Hackathon submission

- Target: ETHGlobal (Bloxchain, ENS and Uniswap prizes). Re-read the event's rules before submitting.
- The root `README.md` must let a judge reproduce the core flow ("do X, see Y"), with no marketing.
- A human builds and approves the submission; agents never invent names, accounts or emails.
