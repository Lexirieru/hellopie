# HelloPie

**AI agents that pay for you from an account you own, inside limits the chain enforces.**

Live app: **https://app.hellopie.xyz** · Demo video: **https://youtu.be/MaXS10hd9kE** · Landing: https://hellopie.xyz · Status: https://status.hellopie.xyz · Trust Center: https://trust.hellopie.xyz

Built for ETHGlobal Agentic Markets (Bloxchain by ParticleCS, ENS, Uniswap Foundation). Everything runs on testnets (Base Sepolia, Ethereum Sepolia). No real money moves.

<p align="center"><img src="docs/readme/screens/landing.jpg" width="820" alt="HelloPie landing page: A Mind that can't spend more than you allow" /></p>

For judges: [JUDGE.md](JUDGE.md) (step-by-step guide) · [docs/proofs.md](docs/proofs.md) (every transaction, with explorer links) · [FEEDBACK.md](FEEDBACK.md) (builder feedback for Bloxchain, Uniswap and ENS)

---

## What it is

An agent that works for someone has to pay for things: data, compute, a supplier, a bill. Today there are two options. Give the AI a card or a hot wallet, and it can spend everything (so can a prompt injection). Or approve every cent by hand, and it is no longer an agent. A rule in the system prompt ("never send more than X") is advice to the model, not a limit.

HelloPie gives people AI agents, called **Minds**, that pay from the owner's **Bloxchain governed account** on Base. The Mind's key sits in a role that may call only four contracts and four functions; anything else reverts on chain. It pays in USDC and EURC, pays European suppliers in EUR through a **Uniswap v3** swap, sells and buys over **x402**, and has its own **ENS** name that other agents can resolve. Every reply runs on a **NEAR AI Cloud** private TEE model and is checked against the hardware attestation before the app marks it "Verified".

## How it flows

```
owner signs in with a wallet (SIWE) and mints a governed account from Bloxchain's BasicFactory
  -> owner signs the guard batch: register functions, whitelist (target, selector) pairs   (Bloxchain)
  -> owner signs the role batch: HELLOPIE_MIND role holding the Mind's key                 (Bloxchain)
  -> owner asks in chat: "pay my Lisbon supplier 0.05 EUR"
  -> Mind quotes USDC -> EURC on the v3 0.05% pool                                         (Uniswap QuoterV2)
  -> owner approves the card; HelloPie's backend checks the daily cap
  -> Mind's key signs approve + exactInputSingle, the relayer broadcasts and pays gas      (Bloxchain + Uniswap SwapRouter02)
  -> supplier receives EURC; anything outside the whitelist reverts: TargetNotWhitelisted
  -> other agents find the Mind at <mind>.<owner>.hellopie.eth                             (ENSv2, Ethereum Sepolia)
```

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

---

## Sponsor integrations, with the exact contracts and code

Every integration below runs against live testnet contracts. Nothing is mocked. Code links are permalinks into this repo at commit [`4dec097`](https://github.com/Lexirieru/hellopie/tree/4dec0971ef806958799e62a1e3db46a3d7d8610c).

### Bloxchain (ParticleCS): the governed account is the agent's wallet

The Mind never holds a key that could drain its owner. Its key is one member of a Bloxchain role, and the account itself refuses any call outside the whitelist, so even a fooled model cannot move money anywhere else.

| Actor | Who | What it may do |
|---|---|---|
| Owner | The user's EOA | Owns the account, signs every configuration change and every review decision (EIP-712) |
| Broadcaster | HelloPie's relayer | Submits signed meta-transactions and pays gas; cannot sign for the Mind or the owner |
| Recovery | An address the owner picks at mint | Bloxchain's recovery role |
| `HELLOPIE_MIND` | The Mind's key (encrypted at rest in the backend) | Request-and-approve only, for whitelisted (target, selector) pairs |

| What | Address | Network |
|---|---|---|
| BasicFactory (official) | `0xd0b7fb73518a6f02a06213c909ecb9f410c48da8` | Base Sepolia |
| Example governed account | [`0xdA9036074C265bcB99bE06828F024C791A0612F2`](https://sepolia.basescan.org/address/0xdA9036074C265bcB99bE06828F024C791A0612F2) | Base Sepolia |

- Guard batch (register `approve`, `exactInputSingle`, `deposit`; whitelist USDC, EURC, SwapRouter02, Credits): [`apps/be/src/bloxchain.ts#L164`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L164)
- Role batch (create `HELLOPIE_MIND`; grant the Mind, the broadcaster and the owner exactly what each needs): [`apps/be/src/bloxchain.ts#L196-L223`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L196-L223)
- Gas sized per action, because an inner out-of-gas does not revert the outer transaction: [`apps/be/src/bloxchain.ts#L53`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L53)
- Review before settle (time-locked request; the owner approves or cancels by signature): [`requestReview` L340](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L340), [`reviewDecisionToSign` L356](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L356), [`submitReviewDecision` L366](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/bloxchain.ts#L366)
- Daily cap, checked by the backend before anything is broadcast (Bloxchain has no on-chain amount limits, and the app says so): [`apps/be/src/wallets.ts#L261`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/wallets.ts#L261)
- **Test the on-chain guard** button in Wallet: the Mind's role sends a WETH transfer that is not whitelisted, and the account rejects it on chain: [`apps/be/src/wallets.ts#L294`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/wallets.ts#L294)

Proof ([docs/proofs.md §1](docs/proofs.md#1-bloxchain-mind-wallet--governed-account)): allowed payment [0x09b8b186…](https://sepolia.basescan.org/tx/0x09b8b186bcdec40bff2e60724f70378b8b5d45fb7e187e67ef2f7de582742d16), rejected WETH call [0x42ee770b…](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a) (`TargetNotWhitelisted`), review approved [0x35d07f01…](https://sepolia.basescan.org/tx/0x35d07f0194571da7263881e832e80a2ba540ea115a4a7bb57cbe133a610144c2).

### Uniswap: EUR payouts from a governed account

A Mind pays a European supplier in EUR without the owner holding EURC. The swap runs from the governed account, so the Mind can swap but still cannot call anything outside the whitelist.

| What | Address / endpoint | Network |
|---|---|---|
| QuoterV2 | `0xC5290058841028F1614F3A6F0F5816cAd0df5E27` | Base Sepolia |
| SwapRouter02 (`exactInputSingle`) | [`0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4`](https://sepolia.basescan.org/address/0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4) | Base Sepolia |
| USDC / EURC (v3 pool, 0.05% fee) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` / `0x808456652fdb597867f38412077A9182bf77359F` | Base Sepolia |
| Paid quote for other agents (x402) | `POST https://api.hellopie.xyz/v1/x402/fx-quote` (0.01 USDC, `eip155:84532`) | Base Sepolia |

- Quote with QuoterV2 `quoteExactInputSingle` (an `eth_call`; nothing is signed): [`apps/be/src/uniswap.ts#L67`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/uniswap.ts#L67)
- Swap calls: exact-amount `approve`, then `exactInputSingle` with the supplier as recipient and a minimum out from the quote less slippage: [`apps/be/src/uniswap.ts#L98-L117`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/uniswap.ts#L98-L117)
- The `fx_swap` tool the Mind calls (waits for the owner's approval): [`engine/src/chainTools.ts#L274`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/engine/src/chainTools.ts#L274)
- The quote sold to other agents over x402: [`apps/be/src/x402Sell.ts#L67`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/x402Sell.ts#L67)

Why the v3 contracts directly and not the Trading API: the Trading API does serve Base Sepolia (84532, Universal Router 2.1.2 `0x8702463e73f74d0b6765aBceb314Ef07aCb92650`, per [Uniswap's supported-chains page](https://developers.uniswap.org/docs/trading/swapping-api/supported-chains), checked 6 Dec 2026), but its calldata goes to Universal Router `execute`, which takes arbitrary command bytes. Whitelisting that selector on the governed account would let the Mind run any route to any recipient. SwapRouter02 `exactInputSingle` is one fixed selector with an explicit recipient and minimum out, so the on-chain whitelist still bounds what the agent can do. Proof ([docs/proofs.md §2](docs/proofs.md#2-uniswap)): swap [0xa831c24d…](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c), x402 quote settlement [0x09540fca…](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734).

### ENS: every Mind is a name other agents can find, verify and pay

ENS does real work here, not cosmetic resolution. An owner's Minds form a subtree of their namespace (`<mind>.<owner>.hellopie.eth` on ENSv2 Sepolia). Each Mind has its own resolver, and Enhanced Access Control gives the Mind's key only `SET_TEXT` on it: the agent can update its own endpoint and nothing else.

| Record | Standard | Value |
|---|---|---|
| `class`, `agent-context`, `agent-endpoint[web\|mcp]` | ENSIP-26 (draft) | `Agent`, a short description, the Mind's web and MCP endpoints |
| `agent-registration[<registry>][<id>]` | ENSIP-25 (draft) | Links the name to its ERC-8004 entry on Base Sepolia |
| `addr` (Base Sepolia), data `accounts[84532]` | ENSIP-28 (draft) | The governed account the Mind pays from |
| data `payment-preference` | ENSIP-31 (draft) | USDC and EURC on Base Sepolia |

| What | Address | Network |
|---|---|---|
| `hellopie.eth` subname registry (ENSv2) | `0xB09757818Baf66aadC08397A586FFc8659dc2565` | Ethereum Sepolia |
| Universal Resolver | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` | Ethereum Sepolia |
| ERC-8004 identity registry | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | Base Sepolia |

- Records written for each Mind: [`apps/be/src/ens.ts#L131`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/ens.ts#L131)
- A resolver per Mind, the Mind's key granted only `SET_TEXT`: [`apps/be/src/ens.ts#L171-L192`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/ens.ts#L171-L192)
- When another agent buys our x402 quote, it can name itself with an `x-agent-ens` header: [`apps/be/src/x402Sell.ts`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/x402Sell.ts)

Proof ([docs/proofs.md §3](docs/proofs.md#3-ens-ethereum-sepolia-ensv2-and-erc-8004)): `treasury.axel.hellopie.eth` resolver [0xbc249b08…](https://sepolia.etherscan.io/tx/0xbc249b0827c68783665b396dc8de4ec8777816a968e33e4b029bda493221dd5a), subname [0x9da176ce…](https://sepolia.etherscan.io/tx/0x9da176ce41c7d22f08b629e6d4d92cc34ad69afb8a1af836784c9ebc7f10fdb7), edit by the Mind's own key [0x26c9cdf6…](https://sepolia.etherscan.io/tx/0x26c9cdf6540963edeb7d78f60a48eded53797877c8bf8487dd5dd330c74c8491).

Full write-up and developer notes for all three: [FEEDBACK.md](FEEDBACK.md).

---

## Screenshots

| | |
|---|---|
| <img src="docs/readme/screens/rules.jpg" width="400" alt="Setting the Mind's rules" /><br>The owner sets what the Mind may call and how much it may spend. | <img src="docs/readme/screens/approval.jpg" width="400" alt="Payment approval card" /><br>Every payment waits for the owner's approval. |
| <img src="docs/readme/screens/guard.jpg" width="400" alt="Wallet with the on-chain guard test rejected" /><br>Wallet: the contract list, the daily caps, and a call rejected on chain (`TargetNotWhitelisted`). | <img src="docs/readme/screens/uniswap-quote.jpg" width="400" alt="Uniswap USDC to EURC quote in chat" /><br>The Mind quotes USDC → EURC on Uniswap v3 before paying a supplier in euros. |

The app scenes are frames from the demo video, recorded on Base Sepolia.

## What else is in the box

| Part | What it does | Code |
|---|---|---|
| Owner approval | Every money tool (`send_payment`, `fx_swap`, `pay_x402`, `topup_credits`) waits for the owner's approval in the app or in Telegram, unless the owner set a rule for small payments to listed addresses. | [`engine/src/chainTools.ts`](engine/src/chainTools.ts), [`engine/src/autoApprove.ts`](engine/src/autoApprove.ts) |
| Pay as you go | Owners top up USDC in the upgradeable `Credits` contract. Each reply is priced at NEAR AI's per-model token price plus a markup and settled on chain in batches. Unused credits can be withdrawn. The first 5 prompts are free. | [`sc/src/Credits.sol`](sc/src/Credits.sol), [`apps/be/src/credits.ts`](apps/be/src/credits.ts) |
| Verifiable AI | Replies come from NEAR AI Cloud private TEE models. Each reply's signature is checked against the hardware attestation before the app shows "Verified". | [`engine/src/verify.ts`](engine/src/verify.ts) |
| Connectors | Minds reach Google Docs, Sheets, Calendar and other apps through Composio once the owner connects an account, and talk to the owner on Telegram. | [`engine/src/composio.ts`](engine/src/composio.ts), [`apps/be/src/connections.ts`](apps/be/src/connections.ts), [`apps/be/src/telegram.ts`](apps/be/src/telegram.ts) |
| One chain config | Every address (tokens, Bloxchain, ENS, Uniswap, x402) lives in one file. Adding a network means adding an entry. | [`chains/chains.json`](chains/chains.json) |
| Attribution | Every transaction the product sends carries the ERC-8021 tag `hellopie`. | [`apps/be/src/chain.ts#L86`](https://github.com/Lexirieru/hellopie/blob/4dec0971ef806958799e62a1e3db46a3d7d8610c/apps/be/src/chain.ts#L86) |

## Deployed contracts

HelloPie's own contracts, Base Sepolia (84532), deployed and verified 6 Dec 2026 (record: [`sc/deployments/84532.json`](sc/deployments/84532.json), details: [`sc/README.md`](sc/README.md)):

| Contract | Proxy | Implementation |
|---|---|---|
| `Credits` | [`0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc) | [`0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69`](https://sepolia.basescan.org/address/0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69) |
| `MindRegistry` | [`0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB) | [`0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4`](https://sepolia.basescan.org/address/0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4) |

Partner contracts are listed with each integration above. Base mainnet: nothing deployed.

## What has run on chain

All in [docs/proofs.md](docs/proofs.md):

- **The whole flow in the web app** (6 Dec, [docs/e2e-report.md](docs/e2e-report.md)): wallet sign-in, a Credits top-up and five batched `Credits.charge` settlements, governed account setup, payments approved and canceled, a Uniswap swap, ERC-8004 agent #11075 and an ENS name.
- **Bloxchain, through the product API** (6 Dec): SIWE login, create a Mind, mint from the plan, both setup batches signed by the owner and broadcast by the relayer in one step each, fund, and a payment.
- **Bloxchain, through the proof script** (`apps/be/scripts/bloxchain-demo.ts`): allowed payment, Uniswap swap, rejected WETH call, Credits top-up through the Mind role, review approved, review canceled.
- **Uniswap x402 quote**: an unpaid request answered 402, and the paid request answered 200 with the quote and a facilitator settlement.
- **ENS**: Mind names with their own resolvers on ENSv2 Sepolia, an edit by the Mind's own key, resolution through the Universal Resolver.

## Run it

### Hosted

Open https://app.hellopie.xyz. You need a browser wallet on Base Sepolia, a little Base Sepolia ETH and USDC ([Coinbase faucet](https://portal.cdp.coinbase.com/products/faucet)), and some Sepolia ETH if you create the ENS name from your own wallet. The API is https://api.hellopie.xyz; the web app reaches it through its own `/api/v1` proxy. Steps for judges: [JUDGE.md](JUDGE.md).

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

Run tests one at a time and `docker compose -p hellopie stop` when done.

### The core flow: do X, see Y

1. Open the app, click **Connect wallet** and sign the Sign-In with Ethereum message. Pick **Payments Mind**, name it, and ask *"How do you pay a supplier in euros?"* The reply carries the **Verified** TEE badge, and the free-prompt counter goes down.
2. Open **Wallet** and follow **Setup steps**: **Create account** (your wallet mints a BasicAccount from Bloxchain's BasicFactory; you choose a recovery address), **Allow the Mind** (sign the guard batch), **Give it its role** (sign the role batch). The relayer broadcasts each step and pays gas. Wallet then shows **It may only call** with USDC, EURC, Uniswap SwapRouter02 and Credits, and "Most it may spend per day", which is HelloPie's backend check.
3. Send some Base Sepolia USDC to the account address shown in Wallet.
4. Click **Test the on-chain guard**. The Mind's role sends a WETH transfer that is not on the whitelist; the account rejects it on chain, and Wallet shows `Rejected on chain: TargetNotWhitelisted` with a link to the transaction.
5. Under **ENS name**, enter a name and click **Create ENS name**. You get `<mind>.<you>.hellopie.eth` with a link to the ENS app, where the records show the governed account on Base Sepolia, `class = Agent` and the payment preference.
6. In the chat: *"Pay 0.05 EUR to 0x… for the invoice."* An approval card shows a Uniswap USDC→EURC quote. Click **Approve**: the swap pays the supplier in EURC, and the transaction shows under **Recent activity** with **View on Explorer**.
7. Ask for a payment above the review threshold. It becomes a time-locked request; **Approve** or **Cancel** it in Wallet with one signature.
8. Ask for a payment above the daily cap. HelloPie's backend refuses it before anything is sent, and the activity shows it as blocked.

### Reproduce the proofs from the command line

From `apps/be`, with `.env` filled in (receipts go to the gitignored `scripts/out/`):

```sh
node --env-file=.env --import tsx scripts/bloxchain-demo.ts            # mint, setup, payment, swap, rejected call, top-up, review
node --env-file=.env --import tsx scripts/ens-demo.ts --account 0x…    # ENS name for a governed account
curl -i -X POST https://api.hellopie.xyz/v1/x402/fx-quote -H 'content-type: application/json' \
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

## Known limits

- **Amount caps are not on chain.** Bloxchain has no on-chain amount limits, so the daily cap and the review threshold are checked by HelloPie's backend before it broadcasts. The target and selector whitelist is on chain. The app labels which is which.
- **x402 purchases come from a small float on the Mind's key.** The governed account cannot sign EIP-3009 (no ERC-1271), so x402 payments use a float under the same backend cap.
- **Review takes a day.** Bloxchain's minimum time lock is 1 day, so a reviewed payment settles sooner only when the owner approves it.
- **ENSIP-28 without the consent proof.** `accounts[84532]` is written without the account's consent signature yet, so readers should treat it as unverified.
- **Testnets only.** Base Sepolia and Ethereum Sepolia; nothing on mainnet.

## How it was built

In small commits, one logical step each, with a conventional prefix and scope; each commit body says why and which tests ran. Every folder has a `CLAUDE.md` describing how it works, kept current with the code.

Use of AI tools: Claude Code (an AI coding agent) was used throughout the codebase: the backend, AI engine, web app, landing, status and Trust Center apps, the Solidity contracts and their tests, the docs, deployment scripts and end-to-end browser testing. The team directed it through the `CLAUDE.md` file in each folder (in the repo), reviewed its work and made the product decisions. In the demo video, the short stickman intro clips were generated with Google Flow (Veo), the voiceover with Gemini text-to-speech, and the cut was assembled in Remotion; every app scene is a real screen recording of HelloPie on Base Sepolia. Inside the product, the Minds themselves run on NEAR AI Cloud models.

## Layout

`chains/` (per-network config), `sc/` (contracts), `engine/` (Mastra + NEAR AI), `apps/be` (API), `apps/fe` (web app), `apps/landing`, `apps/status`, `apps/trust`, `apps/docs`, `docs/` (API contract, proofs, README images), `design/`, `deploy/`. Each folder has a `CLAUDE.md`.

## License

MIT (see `LICENSE`).
