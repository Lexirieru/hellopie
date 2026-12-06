---
title: FAQ
description: Answers about security, data processing, model training, wallets and funds, taken only from what HelloPie's code does.
---

## Security

### Can the AI pay someone the owner did not approve?
No money tool runs without the owner's approval, unless the owner set a payment rule (up to an amount, to addresses the owner listed); swaps, bridges, top-ups and paid requests always ask. Even after approval, the Mind acts through a role on its Bloxchain governed account that may only call whitelisted contracts and functions, so a call to a contract off the list is rejected on chain. Daily caps are checked by HelloPie's backend before it broadcasts (Bloxchain has no on-chain amount limits), and large payments wait as time-locked requests the owner approves or cancels. See [Wallet, limits and approvals](https://hellopie-docs.vercel.app/wallet-and-approvals).

### How are API keys stored?
Encrypted with AES-256-GCM, bound to the owner and the key's name. They are never returned by the API, never put in prompts, and filled in only by the tool for the hosts the owner listed. See [Connections and keys](https://hellopie-docs.vercel.app/connections).

### How are sessions stored?
Only the SHA-256 hash of the session token is stored. The cookie `hf_session` is `HttpOnly`, `SameSite=Lax` and `Secure` on the hosted demo. State-changing requests from an origin HelloPie does not list are refused (`403 bad_origin`).

### Has the repository been checked for leaked keys?
Yes. On 13 Nov 2026 the full git history (all branches) was scanned for key-shaped strings. None were real: the matches were test fixtures and placeholder Telegram tokens. Postgres credentials in the repository are for local development only.

### Can someone else read my Mind or my runs?
Every route checks that the signed-in user owns the Mind or run. Another user's Mind answers `404`, never `403`, so ids cannot be probed.

## Data processing

### What does HelloPie store?
Chat history, the Mind's memory of its owner, encrypted keys, payments, and the proofs behind verified replies. The full table is on [Privacy](https://hellopie-docs.vercel.app/privacy).

### Does the verification proof contain my conversation?
No. It holds signatures, hashes and Intel's TDX quote only, never the conversation text.

### How do I delete my data?
Deleting a chat hides it at once, asks the engine to forget it, and removes it for good after 30 days. Memory can be edited or cleared in the Mind's settings. Guest accounts are deleted with all their Minds after 7 days.

### Who sees my prompts while the model runs?
Nobody outside the TEE: not the cloud provider, not the model host, not NEAR AI. HelloPie's own backend does keep the chat, so the Mind can continue it.

## Model training

### Does HelloPie train models on my data?
No. HelloPie does not train or fine-tune any model. Replies come from models on NEAR AI Cloud, called inside a TEE.

### Which models are used?
`z-ai/glm-5.3-flash` by default, `deepseek-ai/DeepSeek-V4.1-Flash-1017` for reasoning and `Qwen/Qwen3-Embedding-0.6B` for memory, all on NEAR AI Cloud. See [The agent](https://hellopie-docs.vercel.app/agent).

## Wallet & funds

### Is real money involved?
No. Everything runs on Base Sepolia (testnet), whose tokens have no value. HelloPie's own contracts are deployed on Base Sepolia only, and Base mainnet is not used. LI.FI bridge sends need mainnet, so on testnet they are only quoted. See [Testnet phase](https://hellopie-docs.vercel.app/hackathon-phase).

### Who holds the Mind's wallet?
The owner. A Mind operates a Bloxchain governed account whose owner is the owner's own wallet address, with a separate recovery address. HelloPie's relayer is only the broadcaster: it pays gas and holds no owner key, so it cannot widen the Mind's allowlist or move funds outside it. See [`apps/be/src/agentWallet.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts).

### What happens to funds when a Mind is deleted?
Nothing: the account and its funds stay the owner's.

### How is a reply paid for?
The owner tops up prepaid credits with USDC into the Credits contract. After each reply, the backend charges what the engine measured (tokens times NEAR AI's price for that model) plus a markup, with a ref that works once, so a retry never charges twice. Each charge is capped at $2, each account at its daily cap ($20 by default, set by the owner), and unused credits can be withdrawn at any time, even while the contract is paused. See [`sc/src/Credits.sol`](https://github.com/Lexirieru/hellopie/blob/main/sc/src/Credits.sol).

### Is a refused payment on chain?
A payment HelloPie refuses before sending (no approval, over the most the owner agreed to pay for an x402 request, a contract the Mind's role does not allow) has no transaction. HelloPie never shows a transaction link for one.

## Other

### How do I report a security issue?
Open an issue on [GitHub](https://github.com/Lexirieru/hellopie/issues/new). Please do not include keys, personal data or a working exploit in a public issue; describe the problem and we will follow up.

### Where can I see whether HelloPie is up?
On [the status page](https://hellopie-status.vercel.app), checked every 5 minutes. See [Status](https://hellopie-docs.vercel.app/status).
