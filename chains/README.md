# chains/

One place for everything that differs per network, so HelloPie can run on another EVM chain (Base mainnet next)
by adding data, not code.

| File | What |
|---|---|
| `chains.json` | Per network: chain id, RPC, explorer, stablecoins (USDC, EURC: address, decimals, x402 signing domain), Bloxchain governed-account contracts, ERC-8004 registries, ENS (Ethereum Sepolia), x402 facilitator, Uniswap v3 (USDC/EURC) and LI.FI bridge settings. A feature a chain lacks is `null`; the product hides it. |
| `abi/` | ABIs of our contracts (`MindRegistry`, `Credits`), written by `sc/script/export-abi.sh`. |
| `../sc/deployments/<chainId>.json` | Our contract addresses on that chain, written by `sc/script/Deploy.s.sol`. |

The backend and the engine read these files at start (`CHAIN=<key>`, default `base-sepolia`); the web app gets the
active chain from `GET /v1/chain`.

## Adding a chain

1. Add an entry to `chains.json` (check every address has code: `cast code <addr> --rpc-url <rpc>`).
2. Add its RPC and Etherscan entries to `sc/foundry.toml`, then deploy: `forge script script/Deploy.s.sol --rpc-url <key> --broadcast --verify`.
3. Set `CHAIN=<key>` for the backend and engine.

Every address in `chains.json` must have contract code on its chain before it goes in.
