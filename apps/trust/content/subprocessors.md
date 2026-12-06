---
title: Subprocessors
description: The third-party services HelloPie uses, what each one does, and what data it receives.
---

Services outside HelloPie that receive data when you use it. Each entry says what it is for and what it gets.

### NEAR AI Cloud
- **Function:** language model and embeddings
- **Runs in:** a TEE; each reply is verified against the attestation
- **Used for:** every chat reply, workflow step and memory search, and the per-model token prices that set what a reply costs. Prompts and replies are processed inside the TEE.

### Bloxchain
- **Function:** the governed account contracts a Mind's wallet is cloned from
- **Runs in:** on chain only (Bloxchain's BasicFactory on Base Sepolia); no Bloxchain server is called
- **Used for:** the Mind's account: the owner's address is its owner, HelloPie's relayer is its broadcaster, and the Mind's role may only call the whitelisted contracts and functions. Bloxchain receives no data beyond what is public on chain.

### Base RPC
- **Function:** Base network access
- **Runs in:** Base's public RPC (`sepolia.base.org` on testnet)
- **Used for:** sign-in signature checks, credit balances, top-ups, charges, the Mind's account transactions (sent by HelloPie's relayer), payment checks, Uniswap quotes and the status checks. Receives public addresses, calls and transaction hashes.

### ENS
- **Function:** a name per Mind (for example `payments.alice.hellopie.eth`)
- **Runs in:** on chain, on Ethereum Sepolia, through a public Ethereum Sepolia RPC
- **Used for:** the Mind's subname and its text records (MCP endpoint, ERC-8004 agent id, the account it operates). Everything written there is public.

### Uniswap
- **Function:** USDC to EURC conversion (Uniswap v3, USDC/EURC 0.05% pool)
- **Runs in:** on chain on Base Sepolia (QuoterV2 for quotes, SwapRouter02 for swaps); no Uniswap server is called
- **Used for:** quotes and, after the owner approves, swaps from the Mind's account. Only public on-chain data.

### x402 facilitator
- **Function:** settles pay-per-request payments in USDC
- **Runs in:** `x402.org/facilitator` (network `eip155:84532` on testnet)
- **Used for:** only when the owner approves an x402 purchase. Receives the signed payment (amount, token, payer and payee).

### buy agent marketplace
- **Function:** catalog of services other AI agents sell per request over x402
- **Runs in:** `gateway.usebuy.ai`
- **Used for:** the catalog, which the engine downloads and searches itself, so a search sends nothing about the owner. After the owner approves a purchase, the request the Mind wrote goes to that service's own URL from the catalog, with the x402 payment.

### LI.FI
- **Function:** routes to other chains
- **Runs in:** `li.quest`
- **Used for:** bridge quotes and, where the chain allows it, bridge sends after the owner approves. Receives the amount, tokens, chains and the sending and receiving addresses.

### Composio
- **Function:** app connections (OAuth)
- **Runs in:** Composio's hosted service
- **Used for:** Gmail, Google Calendar and Meet, Sheets, Drive, Docs, Notion, Slack, Discord, Outlook, HubSpot and Zoom. Stores and refreshes the OAuth tokens; the tools read and write the owner's app data through it.

### AgentMail
- **Function:** a Mind's own email inbox
- **Runs in:** AgentMail's hosted service
- **Used for:** only Minds with the `email-address` skill. Receives the emails that Mind sends and receives.

### Phala TEE Attestation Explorer
- **Function:** public report for a TEE quote
- **Runs in:** proof.t16z.com
- **Used for:** only when the owner clicks **Check it in TEE Explorer**. Receives the Intel quote, no conversation text; the report is public.

### Vercel
- **Function:** web hosting
- **Runs in:** Vercel
- **Used for:** status.hellopie.xyz and this trust site.

### Cloudflare
- **Function:** DNS and tunnel
- **Runs in:** Cloudflare
- **Used for:** the public names `hellopie.xyz`, `app.hellopie.xyz` and `api.hellopie.xyz`, through a Cloudflare Tunnel to the hosted demo.

### Telegram
- **Function:** chat bot (optional)
- **Runs in:** Telegram
- **Used for:** only Minds whose owner linked a bot. Receives the owner's messages to the bot, the Mind's replies and approval cards.
