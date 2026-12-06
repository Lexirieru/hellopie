---
title: Updates
description: Dated changes to HelloPie's security, verification and availability, each backed by the repository.
---

### Minds act from a Bloxchain governed account
Published 6 December 2026 · Wallet

Each Mind now operates a Bloxchain governed account on Base Sepolia. The owner's address owns it, HelloPie's relayer only broadcasts, and the Mind's role may call only USDC, EURC, Uniswap SwapRouter02 and Credits, with whitelisted functions; anything else is rejected on chain. Daily caps are enforced by the backend, since Bloxchain has no on-chain amount limits. HelloPie's own contracts, MindRegistry and Credits, are deployed and verified on Base Sepolia ([Credits](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc#code)). See [`apps/be/src/agentWallet.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/agentWallet.ts).

### Status page checks the Base services
Published 6 December 2026 · Availability

[The status page](https://hellopie-status.vercel.app) checks Base Sepolia RPC, the x402 facilitator and Uniswap USDC/EURC quotes, next to HelloPie's API and engine, NEAR AI Cloud and the TEE Explorer. See [`apps/be/src/status.ts`](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/status.ts).

### Status page live, after two provider outages
Published 13 November 2026 · Availability

[The status page](https://hellopie-status.vercel.app) checks HelloPie and its providers every 5 minutes. It was built after two outages from outside HelloPie's code in one night: NEAR AI embeddings hung, and a quote API timed out. Minds now say plainly when a provider is down and point to the status page.

### Check a verified reply on Phala's TEE Explorer
Published 12 November 2026 · Verification

**Check it in TEE Explorer** uploads a run's Intel quote and opens a report that reads VERIFIED. Only the quote leaves, no conversation text.

### View proof behind the Verified badge
Published 11 November 2026 · Verification

Every verified reply keeps its proof (signatures, hashes and Intel's TDX quote), and the owner can open it from the badge.
