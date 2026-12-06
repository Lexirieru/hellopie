# ETHGlobal Agentic Markets: submission draft

A ready-to-copy draft for the submission form on the Hacker Dashboard. Fields marked **TODO(Axel)** need a person; agents do not fill in names, accounts or emails. A human reviews and submits (root `CLAUDE.md`, rule 3).

Event rules read 6 Dec 2026 from [ethglobal.com/events/agenticmarkets/info/details](https://ethglobal.com/events/agenticmarkets/info/details) and the [prizes page](https://ethglobal.com/events/agenticmarkets/prizes):

- Deadline: **Sunday 6 December 2026, 12:00 pm EST**.
- Demo video: **2 to 4 minutes**.
- Up to 3 partner prizes. Ours: **ParticleCS (Bloxchain)**, **ENS**, **Uniswap Foundation**.
- The submission must say where and how AI tools were used.

## Fields that need Axel

| Field | Value |
|---|---|
| Team name | TODO(Axel) |
| Members and their ETHGlobal accounts | TODO(Axel) |
| Contact emails | TODO(Axel) |
| Track | TODO(Axel) |
| Live demo URL (required by the ENS prize) | https://hellopie-fe.vercel.app |
| Demo video URL | https://youtu.be/MaXS10hd9kE |
| Bloxchain Builder Feedback Form submitted (repo URL + link to FEEDBACK.md) | TODO(Axel): https://forms.gle/DKkTisEkeEeh7nay7 |
| Uniswap Developer Feedback Form submitted (link to FEEDBACK.md) | TODO(Axel): https://developers.uniswap.org/hackathon-feedback |

## Project name

HelloPie

## Short description

AI agents that pay from governed accounts: on-chain limits, Uniswap EUR payouts, ENS names.

## Long description

HelloPie gives people AI agents, called Minds, that can pay for things without holding a key that could drain their owner.

The problem: an agent that does real work has to pay for data, services and suppliers. Today you either give it a card or a hot wallet, which it (or a prompt injection) can empty, or you approve every cent by hand. A rule in the system prompt is advice to the model, not a limit.

In HelloPie, each Mind acts from its owner's Bloxchain governed account on Base. The owner's wallet owns the account and signs every configuration change. HelloPie's relayer only broadcasts and pays gas. The Mind's own key sits in a custom role that may call only four contracts and four functions: USDC and EURC transfer and approve, Uniswap SwapRouter02 exactInputSingle, and HelloPie's Credits deposit. Anything else reverts on chain. Transfers above a threshold become time-locked requests that the owner approves or cancels with a signature. Bloxchain has no on-chain amount limits, so the daily cap is a backend check, and the app labels it as one.

To pay a European supplier, the Mind quotes USDC to EURC on the Uniswap v3 0.05% pool and swaps through SwapRouter02 from the governed account, paying the supplier directly. Other agents can buy the same quote from HelloPie over x402.

Each Mind also gets an ENS name under its owner, such as payments.alice.hellopie.eth, on ENSv2 Sepolia. Its records give the governed account it pays from, the stablecoins it prefers, its endpoint and its ERC-8004 agent id. The Mind's key can edit only its own text records.

Every reply runs on a NEAR AI Cloud private TEE model and is verified against the hardware attestation. Owners pay as they go from prepaid USDC credits. Everything runs on Base Sepolia and Ethereum Sepolia.

## How it's made

- **Web app**: Next.js, wagmi + viem. Sign-In with Ethereum, no passwords. The owner mints the governed account and signs every setup step in the browser (EIP-712).
- **Backend**: Node 24 `node:http` + zod + Postgres with pgvector. It holds the Mind's key encrypted (AES-256-GCM), builds the Bloxchain meta-transactions with `@bloxchain/sdk` 2.0.2, and broadcasts them from one relayer through a serial queue so concurrent Minds never collide on its nonce.
- **AI engine**: Mastra with NEAR AI Cloud private TEE models through `@ai-sdk/openai-compatible`. Every money tool pauses for the owner's approval in the app or in Telegram.
- **Contracts**: Foundry, OpenZeppelin 5.7 upgradeable (UUPS, ERC-7201 storage). `Credits` (prepaid pay-as-you-go balance, batched charges, daily cap, withdraw any time) and `MindRegistry`, deployed and verified on Base Sepolia.
- **One chain config**: every address (tokens, Bloxchain, ENS, Uniswap, x402) lives in `chains/chains.json`. Adding a network means adding an entry.
- **Attribution**: every transaction carries the ERC-8021 tag `hellopie`.

Notable hacks:

- **Batch gas sized per action.** Bloxchain runs the inner batch as a sub-call, and an inner out-of-gas does not revert the outer transaction, so `eth_estimateGas` can pick a limit where the setup silently fails. We measured about 140k gas inner and 250k to 275k outer per action and size both limits from the action count (`batchGas`). Then we check the inner outcome in every receipt.
- **Two-round setup.** The meta-tx nonce is read from storage, so the guard batch must land before the role batch can be built. The app walks the owner through both steps.
- **Rejected calls explained.** A reverted Mind call is replayed with `eth_call` on the block before and decoded by name (`TargetNotWhitelisted(target, selector)`), so the owner sees why.
- **x402 without ERC-1271.** The governed account cannot sign EIP-3009, so x402 purchases come from a small float on the Mind's key, under the same backend cap.
- **ENS fleet with per-agent rights.** ENSv2 needs a registry per level and Enhanced Access Control is scoped per resolver, so each Mind gets its own resolver, and its key holds only SET_TEXT on it.
- **AI tools.** Built with AI coding agents (including Claude Code), directed by the `CLAUDE.md` file in each folder, which is in the repo. TODO(Axel): add which parts were AI-written or AI-assisted.

## Partner prizes

### ParticleCS: Best Governed Agentic App with Bloxchain Protocol

HelloPie runs every agent payment through a Bloxchain governed account with four actors: the owner's EOA (owner, signs all configuration and review decisions), HelloPie's relayer (broadcaster, pays gas), a recovery address the owner picks, and the Mind's key in the custom role `HELLOPIE_MIND`, which may only sign request-and-approve meta-transactions for whitelisted (target, selector) pairs. The whitelist composes Bloxchain with DeFi and payment rails: USDC and EURC, Uniswap SwapRouter02, and HelloPie's Credits contract. Transfers above a threshold go through review-before-settle: a time-locked request the owner approves or cancels by EIP-712 signature. We use the latest `@bloxchain/contracts` 2.0.0 and `@bloxchain/sdk` 2.0.2 with the official deployment addresses on Base Sepolia, and mint every account from the official BasicFactory. We completed the Bloxchain Builder Feedback Form (TODO(Axel): confirm once submitted); our feedback is in [FEEDBACK.md](../FEEDBACK.md).

- Code: [`apps/be/src/bloxchain.ts`](../apps/be/src/bloxchain.ts) (`buildGuardBatch`, `buildRoleBatch`, `executeAsMind`, `requestReview`), [`apps/be/src/wallets.ts`](../apps/be/src/wallets.ts), [`apps/fe/src/modules/wallet/`](../apps/fe/src/modules/wallet/), [`apps/be/scripts/bloxchain-demo.ts`](../apps/be/scripts/bloxchain-demo.ts)
- Allowed action: [0x09b8b186…](https://sepolia.basescan.org/tx/0x09b8b186bcdec40bff2e60724f70378b8b5d45fb7e187e67ef2f7de582742d16). Rejected action (`TargetNotWhitelisted`): [0x42ee770b…](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a)
- Review approved: [0x35d07f01…](https://sepolia.basescan.org/tx/0x35d07f0194571da7263881e832e80a2ba540ea115a4a7bb57cbe133a610144c2). Review canceled: [0x18791ef3…](https://sepolia.basescan.org/tx/0x18791ef3cb818dc1c336dfefc46b28b28635ff26ea300c86c2a0897d68f15a24)
- Setup through the product API: [mint](https://sepolia.basescan.org/tx/0x2de3e4cabbeb733ccd20c8354e343ca90134e261430e5ea831ca4083884a3b5d), [guard batch](https://sepolia.basescan.org/tx/0xcfd331c6fd5f98c9abfa13c1d3f1313cb94c46131156fd101e0477694f8d7786), [role batch](https://sepolia.basescan.org/tx/0x1c0d00eb00057946c25a4e83c699e202d93d10d7713d82b3d9b1fa9823cf9a38)
- All transactions: [docs/proofs.md §1](proofs.md#1-bloxchain-mind-wallet--governed-account)

### Uniswap Foundation: Build with Uniswap

A Mind pays a European supplier in EUR by swapping USDC to EURC on the Uniswap v3 USDC/EURC 0.05% pool on Base Sepolia. It quotes with QuoterV2 `quoteExactInputSingle`, then sends an exact-amount `approve` and SwapRouter02 `exactInputSingle` from its Bloxchain governed account, with the supplier as recipient and a minimum out from the quote less slippage. Both calls are on the account's on-chain whitelist, so the Mind can swap but cannot call anything else. HelloPie also sells the same Uniswap quote to other agents over x402 at `POST /v1/x402/fx-quote` (0.01 USDC, `eip155:84532`). Our feedback is in [FEEDBACK.md](../FEEDBACK.md), and we submitted the Uniswap Developer Feedback Form (TODO(Axel): confirm once submitted).

- Code: [`apps/be/src/uniswap.ts`](../apps/be/src/uniswap.ts) (`quoteFx` line 65, `swapCalls` line 96), [`apps/be/src/agentTools.ts`](../apps/be/src/agentTools.ts) (`fxSwap`), [`apps/be/src/x402Sell.ts`](../apps/be/src/x402Sell.ts) (`sellFxQuote`), addresses in [`chains/chains.json`](../chains/chains.json) (`uniswap`)
- Swap through the Mind's role: [0xa831c24d…](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c) (0.05 USDC → 0.046796 EURC to the supplier)
- Paid x402 quote, settled: [0x09540fca…](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734) (10 USDC → 9.348542 EURC)
- All transactions: [docs/proofs.md §2](proofs.md#2-uniswap)

### ENS: Best Integration of AI Agents with ENSv2

Each Mind gets a name others can find, verify and pay: `<mind>.<owner>.hellopie.eth` on ENSv2 Sepolia, so an owner's agents form a subtree of their namespace. Each Mind has its own resolver, and Enhanced Access Control gives the Mind's key only SET_TEXT on it: the agent can update its own endpoint and nothing else. The records follow the draft agent ENSIPs: `class = Agent`, `agent-context` and `agent-endpoint[web|mcp]` (ENSIP-26), `agent-registration[<ERC-8004 registry>][<id>]` linking the name to its ERC-8004 entry (ENSIP-25), `addr` on Base Sepolia and data `accounts[84532]` for the governed account it operates (ENSIP-28; written without the consent signature yet), and data `payment-preference` for USDC and EURC on Base Sepolia (ENSIP-31). When another agent buys our x402 quote, it can name itself with an `x-agent-ens` header.

- Code: [`apps/be/src/ens.ts`](../apps/be/src/ens.ts) (`mindRecordCalls`, `createMindName`), [`apps/be/src/identity.ts`](../apps/be/src/identity.ts), [`apps/be/scripts/ens-demo.ts`](../apps/be/scripts/ens-demo.ts)
- `treasury.axel.hellopie.eth`: [resolver with records](https://sepolia.etherscan.io/tx/0xbc249b0827c68783665b396dc8de4ec8777816a968e33e4b029bda493221dd5a), [subname](https://sepolia.etherscan.io/tx/0x9da176ce41c7d22f08b629e6d4d92cc34ad69afb8a1af836784c9ebc7f10fdb7), [EAC edit by the Mind's key](https://sepolia.etherscan.io/tx/0x26c9cdf6540963edeb7d78f60a48eded53797877c8bf8487dd5dd330c74c8491)
- ERC-8004 agent id 11074: [register](https://sepolia.basescan.org/tx/0x742031baa4cfee15249ff019fe78f603a30d981df5cb297df929278645f11b6c)
- All transactions and resolved records: [docs/proofs.md §3](proofs.md#3-ens-ethereum-sepolia-ensv2-and-erc-8004)
- Live demo: https://hellopie-fe.vercel.app (the ENS prize does not accept a video alone)

## Links

- Repository: https://github.com/Lexirieru/hellopie
- Live demo: https://hellopie-fe.vercel.app (landing https://hellopie-landing.vercel.app, status https://hellopie-status.vercel.app, Trust Center https://hellopie-trust.vercel.app)
- Demo video: https://youtu.be/MaXS10hd9kE
- Judge guide: [JUDGE.md](../JUDGE.md)
- On-chain proofs: [docs/proofs.md](proofs.md)
- Builder feedback: [FEEDBACK.md](../FEEDBACK.md)
- Contracts (Base Sepolia): Credits [`0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc), MindRegistry [`0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB)
- Example governed account: [`0xdA9036074C265bcB99bE06828F024C791A0612F2`](https://sepolia.basescan.org/address/0xdA9036074C265bcB99bE06828F024C791A0612F2)

## Demo video script (2 to 4 minutes)

Format: a stickman hook made with Google Flow, then real screen recordings of the app, with a voiceover over both. Target 3:30, hard limit 4:00. Show at least one allowed and one rejected action enforced on chain (a Bloxchain requirement).

### Hook (0:00 to 0:35), stickman, Google Flow

| Time | Picture | Voiceover (draft) |
|---|---|---|
| 0:00 | A stickman shop owner at a desk, clock reads 2:00 a.m., a phone buzzes: "Invoice due today, pay in EUR". | "It's 2 a.m. My supplier in Lisbon wants euros by morning." |
| 0:08 | They look at a friendly AI assistant bubble, then at a wallet with a big padlock; they hesitate. | "An AI could pay it. But give an AI my wallet? One bad prompt and it's gone." |
| 0:16 | The AI gets its own small box (the governed account) with a short list on the side: "USDC, EURC, Uniswap, Credits". A forbidden arrow bounces off the box. | "So my Mind gets its own account with rules on chain. It can only call what I allowed." |
| 0:24 | Dollars go through a small swap machine (Uniswap) and come out as euros to the supplier. A name tag "payments.alice.hellopie.eth" appears on the AI. | "It swaps to euros on Uniswap, pays the supplier, and it has its own ENS name." |
| 0:30 | A large invoice stops at a gate with a timer; the owner wakes up and taps "Approve". | "Anything big waits for me. This is HelloPie." |

### Feature scenes (0:35 to 3:20), screen recording, in app order

| Time | Scene | What to show | Voiceover point |
|---|---|---|---|
| 0:35 | Sign in | **Connect wallet**, sign the SIWE message. | Wallet sign-in, no password. |
| 0:45 | Make a Mind | Choose **Payments Mind**, name it, ask "How do you pay a supplier in euros?"; the **Verified** badge; open the TEE proof. | Replies run in a NEAR AI TEE and are verified. |
| 1:05 | Governed account | **Wallet** → **Setup steps**: **Create account** (mint from Bloxchain's BasicFactory, recovery address), **Allow the Mind**, **Give it its role**. Cut the waits. | Owner owns it, the relayer pays gas, the Mind's key gets a narrow role. |
| 1:35 | The rules | **It may only call** (four contracts) and **Most it may spend per day**, with its "HelloPie's check" label. Basescan shows the account. | The whitelist is on chain; the cap is our backend check, and we say so. |
| 1:50 | ENS name | **Create ENS name** → open it in the ENS app: governed account on Base Sepolia, `class = Agent`, payment preference, ERC-8004 link. | Other agents can find, verify and pay this Mind. |
| 2:10 | Pay in EUR | Chat: "Pay 0.05 EUR to 0x… for invoice 12" → approval card with the Uniswap quote → **Approve** → **Recent activity** → **View on Explorer** (the swap on Basescan). | Quote with QuoterV2, swap through SwapRouter02, supplier paid in EURC. |
| 2:35 | Rejected on chain | Basescan: the WETH transfer reverted with `TargetNotWhitelisted` ([0x42ee770b…](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a)), next to the allowed payment. | Even an approved call outside the list fails on chain. |
| 2:50 | Over the cap | Ask for a payment over the daily cap → refused before sending, listed as blocked. | Nothing left the wallet. |
| 3:00 | Review before settle | A payment over the review threshold → pending in Wallet → owner signs **Approve** (or **Cancel**) → explorer link. | Big payments wait for the owner, enforced by the account's time lock. |
| 3:15 | Agents pay agents (optional, if time allows) | Terminal: `POST /v1/x402/fx-quote` → 402, then paid → 200 with the quote. | Other agents buy our Uniswap quote over x402. |

### Close (3:20 to 3:35)

Stickman owner asleep, phone shows "Invoice paid in EUR". Voiceover: "HelloPie: agents that pay, inside limits you set on chain." End card: repo URL, live demo URL (https://hellopie-fe.vercel.app), "Bloxchain · Uniswap · ENS · NEAR AI".

Recording notes: use testnet amounts only. Show explorer pages for every transaction you mention. Keep keys, `.env` files and private browser tabs off screen.
