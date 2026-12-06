# Hedera: what matters for an agent-payments product

Research note, 6 Dec 2026. Hedera is a prize sponsor at ETHGlobal Agentic Markets; HelloPie does not target its prizes today. This note summarises what we would need if we added Hedera as a chain.

Sources, read 6 Dec 2026:
- The "Links and Resources" lists under Hedera's prizes on the [event prizes page](https://ethglobal.com/events/agenticmarkets/prizes). There is no page with that title on docs.hedera.com; the list points to Scaffold HBAR, Hedera Skills, the developer docs, the Hedera Agent Kit and the Blocky402 facilitator.
- [docs.hedera.com](https://docs.hedera.com) through its [`llms.txt`](https://docs.hedera.com/llms.txt) index and the pages linked below.

## EVM compatibility

- Solidity contracts deploy through the **Hiero JSON-RPC Relay**, so MetaMask, Hardhat, Foundry and viem work with a custom network ([EVM quickstarts](https://docs.hedera.com/evm/index.md)).
- Chain ids: mainnet **295**, testnet **296**, previewnet 297 ([MetaMask setup](https://docs.hedera.com/evm/quickstart/setup-metamask.md)).
- Differences that would affect us ([EVM differences](https://docs.hedera.com/evm/differences/index.md)):
  - HBAR has 18 decimals on the JSON-RPC wire (weibars) but 8 inside the EVM (tinybars): `msg.value` and `balance` are in tinybars ([decimal handling](https://docs.hedera.com/evm/differences/hbar-decimals.md)).
  - An EVM address maps to a native account (`0.0.n`). Sending to a new EVM address auto-creates a "hollow" account that can receive but not send until it signs a transaction with its ECDSA key ([faucet page](https://docs.hedera.com/learn/getting-started/testnet-faucet.md), [account model](https://docs.hedera.com/evm/development/accounts.md)).
  - Tokens need **association** with an account before it can hold them.
  - Use ECDSA (secp256k1) keys for EVM accounts. ED25519 accounts exist, and contracts verify them through `isAuthorized` / `isAuthorizedRaw` (HIP-632).
- Bloxchain: not checked whether it is officially deployed on Hedera. Our governed-account flow depends on it.

## Hedera Token Service (HTS)

- Native fungible tokens and NFTs without a contract, with built-in KYC, freeze, pause, custom fees and atomic multi-token transfers ([HTS overview](https://docs.hedera.com/learn/core-concepts/tokens/hts-overview.md)).
- From Solidity, HTS is reached through the system contract at `0x167`. HTS tokens can also be used as ERC-20 / ERC-721 through facade contracts ([hybrid tokenization](https://docs.hedera.com/evm/hedera-services/hybrid/index.md)).
- For us: USDC on Hedera is an HTS token, so the Mind's account would need to associate it first. Not checked: whether EURC exists on Hedera testnet.

## Agent tooling

- **Hedera Agent Kit** (JS and Python): LLM tools for Hedera transfers, tokens, consensus and mirror-node queries, with plugins and "hooks and policies" for guardrails, plus a local MCP server ([Agent Kit](https://docs.hedera.com/solutions/ai/agent-kit/index.md), [JS quickstart](https://docs.hedera.com/solutions/ai/agent-kit/js/quickstart.md), [repo](https://github.com/hashgraph/hedera-agent-kit-js)). The docs say to import the SDK as `@hiero-ledger/sdk`; new releases no longer ship as `@hashgraph/sdk`.
- **AI Studio**: Agent Kit, Agent Lab, a hosted Network MCP Server, and x402 ([AI Studio](https://docs.hedera.com/solutions/ai/index.md)).
- **x402 on Hedera**: the `@x402/hedera` packages, scheme `exact`, network ids like `hedera:testnet`. A facilitator pays the fee ([pay](https://docs.hedera.com/solutions/ai/x402/pay-with-x402.md), [accept](https://docs.hedera.com/solutions/ai/x402/merchant-integration.md)). The event lists the [Blocky402](https://blocky402.com/) facilitator. Our x402 seller uses `https://x402.org/facilitator` on `eip155:84532`, so Hedera would need a facilitator that advertises Hedera.
- **Hedera Skills** for coding agents: [hedera-dev/hedera-skills](https://github.com/hedera-dev/hedera-skills). Starter templates: [Scaffold HBAR](https://docs.hedera.com/solutions/tools/scaffold-hbar).

## Testnet access

- **Faucet**: [portal.hedera.com/faucet](https://portal.hedera.com/faucet). Enter an EVM address and receive 100 testnet HBAR; this auto-creates the account. No portal account needed. A [Faucet API](https://docs.hedera.com/learn/getting-started/faucet-api.md) exists for scripts and CI.
- **Portal account**: [portal.hedera.com](https://portal.hedera.com/) gives an account id and keys for testnet or previewnet. Testnet resets change account ids; keys stay ([testnet accounts](https://docs.hedera.com/networks/testnet/access.md)).

## RPC

| Network | Chain id | Hashio | thirdweb |
|---|---|---|---|
| Mainnet | 295 | `https://mainnet.hashio.io/api` | `https://295.rpc.thirdweb.com` |
| Testnet | 296 | `https://testnet.hashio.io/api` | `https://296.rpc.thirdweb.com` |
| Previewnet | 297 | `https://previewnet.hashio.io/api` | `https://297.rpc.thirdweb.com` |

The docs mark Hashio as development and testing only; for production they point to Validation Cloud, QuickNode or a self-hosted relay ([JSON-RPC relay](https://docs.hedera.com/evm/development/json-rpc/index.md)). Mirror nodes serve history and state queries over REST.

## Explorers

- **HashScan** ([hashscan.io](https://hashscan.io/)), the official explorer for mainnet, testnet and previewnet, built on the Hiero Mirror Node Explorer. Transaction ids look like `0.0.48750443@1671560120.085845879`; entities are `0.0.n`.
- Community: Arkhia Explorer ([explorers page](https://docs.hedera.com/networks/community-mirror-nodes-explorers.md)).

## Hedera prize tracks at this event (for reference)

From the [prizes page](https://ethglobal.com/events/agenticmarkets/prizes): "Most Profitable Agent" (an agent with its own Hedera account that earns from others and pays for its own inputs, with a ledger on HashScan), "Smartest DeFi Agent" (an agent that decides on and executes a DeFi action on Hedera; extra points for guardrails, x402 and ERC-8004 / HCS-14 identity), and "Built on Hedera" for Continuity Track projects. Each asks for a public repo and a demo video of five minutes or less. HelloPie would need a chain entry in `chains/chains.json` for Hedera testnet and a governed-account equivalent before it could enter.
