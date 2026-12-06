# HelloPie

HelloPie gives people AI agents ("Minds") that can pay for things without holding a key that could drain their owner. Each Mind acts from its owner's **Bloxchain governed account** on Base, through a role that may call only whitelisted contracts and functions. It pays in USDC and EURC, pays European suppliers in EUR through a **Uniswap v3** swap, buys from other agents over **x402**, and has its own **ENS** name that other agents can resolve. Every reply runs on a **NEAR AI Cloud private TEE** model and can be verified.

Built for ETHGlobal Agentic Markets (partner prizes: Bloxchain by ParticleCS, ENS, Uniswap Foundation). Everything runs on testnets (Base Sepolia, Ethereum Sepolia). No real money moves.

- Live demo: https://app.hellopie.xyz (web app). Landing: https://hellopie.xyz. Status: https://status.hellopie.xyz. Trust Center: https://trust.hellopie.xyz.
- Demo video: https://youtu.be/MaXS10hd9kE
- On-chain proofs (every transaction, with explorer links): [docs/proofs.md](docs/proofs.md)
- Judge guide: [JUDGE.md](JUDGE.md)
- Builder feedback for Bloxchain, Uniswap and ENS: [FEEDBACK.md](FEEDBACK.md)

## The problem

An agent that works for someone has to pay for things: data, compute, a supplier, a bill. Today that means one of two things. Either you give the AI a card or a hot wallet, and it can spend everything (so can a prompt injection). Or you approve every cent by hand, and it is no longer an agent. A rule in the system prompt ("never send more than X") is advice to the model, not a limit.

## How it works

```
 Owner (browser wallet, SIWE)                         Other agents
   │ signs setup, approves payments                     │ resolve payments.alice.hellopie.eth (ENS, Ethereum Sepolia)
   ▼                                                    │ buy a USDC/EURC quote over x402
 apps/fe (Next.js, wagmi + viem) ──► apps/be (API, Postgres) ◄── engine (Mastra + NEAR AI Cloud TEE models)
                                       │  relayer broadcasts, pays gas; daily caps checked here
                                       ▼
                       Bloxchain governed account (BasicAccount, Base Sepolia)
                         owner = owner's EOA, broadcaster = HelloPie relayer, recovery = owner's choice
                         role HELLOPIE_MIND (the Mind's key): may only call
                           USDC / EURC  transfer, approve
                           Uniswap SwapRouter02  exactInputSingle   (USDC/EURC 0.05% pool, quoted by QuoterV2)
                           HelloPie Credits  deposit
                         anything else reverts on chain: TargetNotWhitelisted / NoPermission
                         large transfers: time-locked request, the owner approves or cancels
```

| Part | What it does | Code |
|---|---|---|
| Governed account | The owner mints a BasicAccount from Bloxchain's official BasicFactory in the browser, then signs two setup batches: guard (register functions, whitelist targets) and role (create `HELLOPIE_MIND` with the Mind's key and grant it). | [`apps/be/src/bloxchain.ts`](apps/be/src/bloxchain.ts), [`apps/be/src/wallets.ts`](apps/be/src/wallets.ts), [`apps/fe/src/modules/wallet/`](apps/fe/src/modules/wallet/) |
| Amount limits | Bloxchain has no on-chain amount limits, so HelloPie's backend enforces the per-token daily cap before it broadcasts (`checkSpend`). The UI says which limit is on chain and which is a backend check. | [`apps/be/src/wallets.ts`](apps/be/src/wallets.ts) (`checkSpend`, line 261) |
| Review before settle | A transfer over the review threshold becomes a time-locked request on the account. The owner approves or cancels it with an EIP-712 signature, and the relayer submits it. | [`apps/be/src/bloxchain.ts`](apps/be/src/bloxchain.ts) (`requestReview`, `reviewDecisionToSign`, `submitReviewDecision`) |
| Owner approval | Every money tool (`send_payment`, `fx_swap`, `pay_x402`, `topup_credits`) waits for the owner's approval in the app or in Telegram, unless the owner set a rule for small payments to listed addresses. | [`engine/src/chainTools.ts`](engine/src/chainTools.ts), [`engine/src/autoApprove.ts`](engine/src/autoApprove.ts) |
| EUR payouts | Quote USDC→EURC with Uniswap v3 QuoterV2, then approve plus SwapRouter02 `exactInputSingle` from the governed account, paying the supplier directly. | [`apps/be/src/uniswap.ts`](apps/be/src/uniswap.ts) (`quoteFx` line 65, `swapCalls` line 96), [`apps/be/src/agentTools.ts`](apps/be/src/agentTools.ts) (`fxSwap`) |
| Sell to agents | `POST /v1/x402/fx-quote` sells a Uniswap USDC/EURC quote over x402 (facilitator `https://x402.org/facilitator`, `eip155:84532`, 0.01 USDC). An optional `x-agent-ens` header names the calling agent. | [`apps/be/src/x402Sell.ts`](apps/be/src/x402Sell.ts) |
| Identity | Each Mind gets an ERC-8004 agent id (Base Sepolia) and an ENSv2 subname `<mind>.<owner>.hellopie.eth` (Ethereum Sepolia) with its own resolver. The records hold `class`, `agent-context`, `agent-endpoint[web\|mcp]`, `addr` on Base Sepolia, `accounts[84532]`, `payment-preference` and the ERC-8004 link. The Mind's key may edit only its own text records (Enhanced Access Control). | [`apps/be/src/ens.ts`](apps/be/src/ens.ts) (`mindRecordCalls` line 131, `createMindName` line 171), [`apps/be/src/identity.ts`](apps/be/src/identity.ts) |
| Pay as you go | Owners top up USDC in the upgradeable `Credits` contract. Each reply is priced at NEAR AI's per-model token price plus a markup and settled on chain in batches. Unused credits can be withdrawn. The first 5 prompts are free. | [`sc/src/Credits.sol`](sc/src/Credits.sol), [`apps/be/src/credits.ts`](apps/be/src/credits.ts) |
| Verifiable AI | Replies come from NEAR AI Cloud private TEE models. Each reply's signature is checked against the hardware attestation before the app shows "Verified". | [`engine/src/verify.ts`](engine/src/verify.ts) |
| Attribution | Every transaction the product sends carries the ERC-8021 tag `hellopie`. | [`apps/be/src/chain.ts`](apps/be/src/chain.ts) |

All chain data (RPC, tokens, Bloxchain, ENS, Uniswap, x402) comes from one file, [`chains/chains.json`](chains/chains.json).

## Prize tracks

| Track | What we built | Code | Proof |
|---|---|---|---|
| **Bloxchain**: Best Governed Agentic App | Owner + relayer + Mind key + recovery on one governed account; whitelist on chain; review-before-settle; Uniswap and Credits composed behind the whitelist. One allowed and one rejected action on chain. | [`apps/be/src/bloxchain.ts`](apps/be/src/bloxchain.ts), [`apps/be/src/wallets.ts`](apps/be/src/wallets.ts), [`apps/be/scripts/bloxchain-demo.ts`](apps/be/scripts/bloxchain-demo.ts) | [docs/proofs.md §1](docs/proofs.md#1-bloxchain-mind-wallet--governed-account): allowed payment [0x09b8b186…](https://sepolia.basescan.org/tx/0x09b8b186bcdec40bff2e60724f70378b8b5d45fb7e187e67ef2f7de582742d16), rejected WETH call [0x42ee770b…](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a), review approved [0x35d07f01…](https://sepolia.basescan.org/tx/0x35d07f0194571da7263881e832e80a2ba540ea115a4a7bb57cbe133a610144c2) |
| **Uniswap**: Build with Uniswap | USDC→EURC on the v3 0.05% pool, quoted by QuoterV2, swapped through SwapRouter02 from the governed account; the quote sold to other agents over x402. | [`apps/be/src/uniswap.ts`](apps/be/src/uniswap.ts), [`apps/be/src/agentTools.ts`](apps/be/src/agentTools.ts), [`apps/be/src/x402Sell.ts`](apps/be/src/x402Sell.ts) | [docs/proofs.md §2](docs/proofs.md#2-uniswap): swap [0xa831c24d…](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c), x402 quote settlement [0x09540fca…](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734) |
| **ENS**: Best Integration of AI Agents with ENSv2 | Mind fleet as a subtree (`<mind>.<owner>.hellopie.eth`), a resolver per Mind, EAC so the Mind's key edits only its own records, agent records (ENSIP-25/26/28/31), link to the ERC-8004 entry. | [`apps/be/src/ens.ts`](apps/be/src/ens.ts), [`apps/be/scripts/ens-demo.ts`](apps/be/scripts/ens-demo.ts) | [docs/proofs.md §3](docs/proofs.md#3-ens-ethereum-sepolia-ensv2-and-erc-8004): `treasury.axel.hellopie.eth` resolver [0xbc249b08…](https://sepolia.etherscan.io/tx/0xbc249b0827c68783665b396dc8de4ec8777816a968e33e4b029bda493221dd5a), subname [0x9da176ce…](https://sepolia.etherscan.io/tx/0x9da176ce41c7d22f08b629e6d4d92cc34ad69afb8a1af836784c9ebc7f10fdb7), EAC edit by the Mind key [0x26c9cdf6…](https://sepolia.etherscan.io/tx/0x26c9cdf6540963edeb7d78f60a48eded53797877c8bf8487dd5dd330c74c8491) |

## Deployed contracts

HelloPie's own contracts, Base Sepolia (84532), deployed and verified 6 Dec 2026 (record: [`sc/deployments/84532.json`](sc/deployments/84532.json), details: [`sc/README.md`](sc/README.md)):

| Contract | Proxy | Implementation |
|---|---|---|
| `Credits` | [`0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc) | [`0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69`](https://sepolia.basescan.org/address/0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69) |
| `MindRegistry` | [`0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB) | [`0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4`](https://sepolia.basescan.org/address/0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4) |

Partner contracts we call (from [`chains/chains.json`](chains/chains.json)):

| What | Network | Address |
|---|---|---|
| Bloxchain BasicFactory (official) | Base Sepolia | `0xd0b7fb73518a6f02a06213c909ecb9f410c48da8` |
| Example governed account (API setup, 6 Dec) | Base Sepolia | [`0xdA9036074C265bcB99bE06828F024C791A0612F2`](https://sepolia.basescan.org/address/0xdA9036074C265bcB99bE06828F024C791A0612F2) |
| Uniswap v3 QuoterV2 | Base Sepolia | `0xC5290058841028F1614F3A6F0F5816cAd0df5E27` |
| Uniswap SwapRouter02 | Base Sepolia | `0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4` |
| USDC / EURC | Base Sepolia | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` / `0x808456652fdb597867f38412077A9182bf77359F` |
| ERC-8004 identity registry | Base Sepolia | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| `hellopie.eth` subname registry (ENSv2) | Ethereum Sepolia | `0xB09757818Baf66aadC08397A586FFc8659dc2565` |
| ENS Universal Resolver | Ethereum Sepolia | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |

## Status

What has run on chain (all in [docs/proofs.md](docs/proofs.md)):

- **Bloxchain, through the product API** (6 Dec): SIWE login, create a Mind, mint from the plan, both setup batches signed by the owner and broadcast by the relayer in one step each, fund, and a payment through the internal wallet route.
- **Bloxchain, through the proof script** (`apps/be/scripts/bloxchain-demo.ts`, 6 Dec): allowed payment, Uniswap swap, rejected WETH call, Credits top-up through the Mind role, review approved, review canceled.
- **Uniswap x402 quote**: an unpaid request answered 402, and the paid request answered 200 with the quote and a facilitator settlement.
- **ENS**: two Mind names with their own resolvers on ENSv2 Sepolia, an EAC edit by the Mind key, resolution through the Universal Resolver. Created with `apps/be/scripts/ens-demo.ts`. The app's own route (`POST /v1/minds/{id}/identity/ens`) created `pennye2e.e2etest1206.hellopie.eth` in the browser run below.
- **ERC-8004**: agent id 11074.

- **The whole flow in the web app** (6 Dec, [docs/e2e-report.md](docs/e2e-report.md)): wallet sign-in, a Credits top-up and five batched `Credits.charge` settlements, governed account setup, payments approved and canceled, a Uniswap swap, ERC-8004 agent #11075 and an ENS name. Not shown in the UI: the on-chain rejection (proven by the script run above). Composio stopped at Google sign-in.

Base mainnet: nothing deployed.

## Try it

### Hosted

Web app: https://app.hellopie.xyz (landing https://hellopie.xyz, status https://status.hellopie.xyz, Trust Center https://trust.hellopie.xyz). The API behind it is https://api.hellopie.xyz (a VPS, HTTPS with Let's Encrypt); the web app reaches it through its own `/api/v1` proxy on Vercel. The `*.vercel.app` URLs (`hellopie-fe`, `hellopie-landing`, `hellopie-status`, `hellopie-trust`, `hellopie-docs`) still work as fallbacks. Steps for judges are in [JUDGE.md](JUDGE.md). You need a browser wallet on Base Sepolia, a little Base Sepolia ETH and USDC ([Coinbase faucet](https://portal.cdp.coinbase.com/products/faucet)), and some Sepolia ETH if you create the ENS name from your own wallet.

### Local

Prerequisites: Bun 1.3.9, Node 24.22.1 or later, Docker (Postgres with pgvector), Foundry, a NEAR AI Cloud API key. For the money flow on Base Sepolia, also: a relayer key with Base Sepolia ETH (`BLOXCHAIN_BROADCASTER_PRIVATE_KEY`), a biller key (`BILLER_PRIVATE_KEY`) for credits, and an ENS key that owns `hellopie.eth` on Sepolia (`ENS_OWNER_PRIVATE_KEY`) for names.

```sh
git clone --recurse-submodules https://github.com/Lexirieru/hellopie && cd hellopie
docker compose -p hellopie up -d postgres          # pgvector on :55432
cp engine/.env.example engine/.env                 # NEARAI_API_KEY, ENGINE_API_KEY, BACKEND_URL=http://localhost:4000
cp apps/be/.env.example apps/be/.env               # ENGINE_API_KEY (same), SECRETS_MASTER_KEY, keys above, X402_PAY_TO
(cd engine && bun install && bun run dev)          # :4100
(cd apps/be && bun install && bun run dev)         # :4000, applies migrations at start
(cd apps/fe && bun install && bun run dev)         # :3000
```

Keep it light: run tests one at a time and `docker compose -p hellopie stop` when done.

### The core flow: do X, see Y

1. Open http://localhost:3000, click **Connect wallet** and sign the Sign-In with Ethereum message. Pick **Payments Mind**, name it, and ask *"How do you pay a supplier in euros?"* You get a reply with the **Verified** TEE badge, and the free-prompt counter goes down.
2. Open **Wallet**. Follow **Setup steps**: **Create account** (your wallet mints a BasicAccount from Bloxchain's BasicFactory; you choose a recovery address), **Allow the Mind** (sign the guard batch), **Give it its role** (sign the role batch). The relayer broadcasts each step and pays gas. The Wallet then shows **It may only call** with USDC, EURC, Uniswap SwapRouter02 and Credits, and the line "Most it may spend per day", which is HelloPie's backend check.
3. Send some Base Sepolia USDC to the account address shown in Wallet.
4. In **Wallet**, enter a name under **ENS name** and click **Create ENS name**. You get `<mind>.<you>.hellopie.eth` with a link to the ENS app, where the records show the governed account on Base Sepolia, `class = Agent` and the payment preference.
5. In the chat: *"Pay 0.05 EUR to 0x… for the invoice."* An approval card shows a Uniswap USDC→EURC quote. Click **Approve**: the swap pays the supplier in EURC, and the transaction shows under **Recent activity** with **View on Explorer**.
6. Ask for a payment above the review threshold. It becomes a time-locked request; **Approve** or **Cancel** it in Wallet with one signature.
7. Ask for a payment above the daily cap. HelloPie's backend refuses it before anything is sent, and the activity shows it as blocked.
8. A call outside the whitelist is refused by the account on chain. The app never sends one, so see the proof: [rejected WETH transfer](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a) (`TargetNotWhitelisted`), or run `apps/be/scripts/bloxchain-demo.ts` yourself.

Steps 2 to 7 follow the product code. The same setup and payment ran through the API on 6 Dec (proofs §1); the click-through in the app is what the current E2E run checks.

### Reproduce the proofs from the command line

From `apps/be`, with `.env` filled in (receipts go to the gitignored `scripts/out/`):

```sh
node --env-file=.env --import tsx scripts/bloxchain-demo.ts            # mint, setup, payment, swap, rejected call, top-up, review
node --env-file=.env --import tsx scripts/ens-demo.ts --account 0x…    # ENS name for a governed account
curl -i -X POST http://localhost:4000/v1/x402/fx-quote -H 'content-type: application/json' \
  -d '{"sell":"USDC","buy":"EURC","amount":"10"}'                       # 402 with an x402 v2 challenge
```

## Tests

| Folder | Command |
|---|---|
| `sc` | `forge test` |
| `apps/be` | `bun run test` (local Postgres, fake engine, fake wallet), `bun run load`, `bun run load:payments` |
| `engine` | `bun run test:unit` |
| `apps/fe` | `bun run typecheck && bun run lint && bun run test && bun run build` |
| `apps/status`, `apps/trust` | `bun run typecheck && bun run test` |
| `apps/docs` | `bunx mint@4.2.1184 broken-links --check-anchors` |

Tests never call NEAR AI or a chain. Results are reported in each commit body.

## How it was built

In small commits, one logical step each, with a conventional prefix and scope; each commit body says why and which tests ran. Every folder has a `CLAUDE.md` describing how it works, kept current with the code.

Use of AI tools: the team used AI coding agents (including Claude Code) throughout, directed by the `CLAUDE.md` files in each folder, which are part of the repo. `TODO(Axel): state which parts were written or assisted by AI, as the ETHGlobal rules ask.`


## Layout

`chains/` (per-network config), `sc/` (contracts), `engine/` (Mastra + NEAR AI), `apps/be` (API), `apps/fe` (web app), `apps/landing`, `apps/status`, `apps/trust`, `apps/docs`, `docs/` (API contract, proofs), `design/`, `deploy/`. Each folder has a `CLAUDE.md`.

## License

MIT (see `LICENSE`).
