---
title: Trust Center
description: How HelloPie keeps an AI agent's money rules out of the model's reach on Base, with every claim linked to something you can check yourself.
---

HelloPie gives a person an AI agent (a Mind) that can pay, so the limits that matter sit outside the model: the Mind acts from a governed account its owner owns, through a role that can only call whitelisted contracts and functions, every money move waits for the owner's approval, the Credits contract bounds what a reply can cost, and every reply carries a proof from NEAR AI Cloud's TEE. This Trust Center lists what is protected, how it is protected, and where each claim can be verified.

## Scope and controls

What each part of HelloPie is covered by. Every "Yes" links to its proof. "N/A" means the control does not apply to that part.

| Scope | TEE-verified | Limits enforced on chain | Source verified (Basescan) | Source public |
|---|---|---|---|---|
| Chat inference (NEAR AI Cloud) | [Yes](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2) | N/A | N/A | [Yes](https://github.com/Lexirieru/hellopie/blob/main/engine/src/verify.ts) |
| Mind wallet (Bloxchain governed account, Mind role) | N/A | [Yes](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts) | N/A | [Yes](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts) |
| Credits contract (pay as you go) | N/A | [Yes](https://github.com/Lexirieru/hellopie/blob/main/sc/src/Credits.sol) | [Yes](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc#code) | [Yes](https://github.com/Lexirieru/hellopie/blob/main/sc/src/Credits.sol) |
| MindRegistry contract | N/A | N/A | [Yes](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB#code) | [Yes](https://github.com/Lexirieru/hellopie/blob/main/sc/src/MindRegistry.sol) |
| Hosted demo (app and API) | N/A | N/A | N/A | [Yes](https://github.com/Lexirieru/hellopie) |

HelloPie's own contracts are deployed and source-verified on Base Sepolia (testnet) since 6 Dec 2026: [MindRegistry](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB#code) and [Credits](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc#code) ([deployments](https://github.com/Lexirieru/hellopie/blob/main/sc/README.md#deployed)). Replies have been charged on chain through Credits ([proofs](https://github.com/Lexirieru/hellopie/blob/main/docs/proofs.md)). Base mainnet: not deployed. "Source public" means the code is published under the MIT license ([LICENSE](https://github.com/Lexirieru/hellopie/blob/main/LICENSE)). The hosted API names the commit it runs at [/v1/health](http://api-hellopie.43-159-63-76.sslip.io/v1/health) (`revision`).

## Controls

HelloPie holds no compliance certification. These are the controls that exist in the code, each with where to check it.

### Owner approval for every money move
Payments, x402 purchases on the agent marketplace, Uniswap swaps, LI.FI bridge sends and credit top-ups from the Mind's wallet all wait for the owner's approval. The only exception is a payment rule the owner sets: up to an amount, to addresses the owner listed. Swaps, bridges, top-ups and paid requests always ask. See [`engine/src/chainTools.ts`](https://github.com/Lexirieru/hellopie/blob/main/engine/src/chainTools.ts) (`requireApproval`) and [`engine/src/autoApprove.ts`](https://github.com/Lexirieru/hellopie/blob/main/engine/src/autoApprove.ts).

### Contract and function allowlist enforced on chain
Each Mind has a Bloxchain governed account. The Mind acts through a request-only role (`HELLOPIE_MIND`) that may only call whitelisted targets (USDC, EURC, Uniswap SwapRouter02 and Credits) with whitelisted functions (ERC-20 `transfer` and `approve`, `exactInputSingle`, `Credits.deposit`). Anything else is rejected by the account on chain (`TargetNotWhitelisted` or `NoPermission`). Bloxchain has no on-chain amount limits, so the daily caps are enforced by HelloPie's backend before it broadcasts, not by the chain. Large payments are time-locked requests the owner approves or cancels before they settle. See [`apps/be/src/agentWallet.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts).

### The owner keeps the account
The owner's own wallet address is the account's owner, and a separate recovery address can take it back. HelloPie's relayer is only the broadcaster: it pays gas and sends what the Mind's role is allowed to send, and it holds no owner key, so it cannot widen the allowlist or move funds outside it. Deleting a Mind leaves the account and its funds with the owner. See [`apps/be/src/agentWallet.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts).

### Credits contract limits
Every charge for a reply is capped per call ($2) and by the account's daily cap ($20 by default, which the owner can change with `setDailyCap`), each charge ref works once, and unused credits can be withdrawn at any time, even while the contract is paused. See [`sc/src/Credits.sol`](https://github.com/Lexirieru/hellopie/blob/main/sc/src/Credits.sol) and its [tests](https://github.com/Lexirieru/hellopie/blob/main/sc/test/Credits.t.sol).

### Verified replies
Each reply's signature is checked against NEAR AI Cloud's TEE attestation before the badge shows, and the proof opens on Phala's TEE Explorer. See [Verified replies](https://hellopie-docs.vercel.app/verified-replies).

### Secrets the model never sees
API keys are encrypted with AES-256-GCM and filled in only by the tool, for the hosts the owner listed. Any per-Mind secret the backend keeps is encrypted the same way, bound to its Mind. See [`apps/be/src/crypto.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/crypto.ts) and [Connections and keys](https://hellopie-docs.vercel.app/connections).

### Verified contract source
MindRegistry and Credits are UUPS proxies, deployed only through the OpenZeppelin Upgrades scripts and always source-verified on Basescan. On Base Sepolia: [MindRegistry](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB#code) and [Credits](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc#code), both verified. See [Contracts](https://hellopie-docs.vercel.app/contracts).
