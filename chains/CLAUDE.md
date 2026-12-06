# CLAUDE.md — chains/

The one place for everything that differs per network. Owner: Axel. Root rules in `/CLAUDE.md` apply.

**Update this file and `README.md` whenever an entry, a field or a consumer changes.**

## Files

- `chains.json`: one entry per network key under `chains` (today only `base-sepolia`; Base mainnet is added later). Fields: `chainId`, `name`, `testnet`, `rpcUrl`, `explorer`, `nativeSymbol` (ETH), `nativeToken` (null on Base: ETH has no ERC-20 form), `faucet`, `attributionRequired`, `stablecoins` (USDC and EURC: address, decimals, currency, x402 signing domain), `bloxchain` (BasicFactory, BasicAccount implementation, EngineBlox library, time-lock period for review-before-settle), `erc8004` (identity and reputation registries, + `scanSlug` for 8004scan, null where 8004scan has no listing we could confirm), `ens` (Ethereum Sepolia: RPC, parent name `hellopie.eth`, resolvers), `basenames` (Base Sepolia only: Basenames testnet under `basetest.eth`: registry, base registrar, the UpgradeableRegistrarController and UpgradeableL2Resolver proxies used for new names, the legacy controller and resolver, reverse registrar, price oracle, and the L1Resolver on Sepolia; from the github.com/base/basenames README, code checked 6 Dec 2026; read by `apps/be/scripts/basename-setup.ts` only), `x402` (facilitator URL and network), `uniswap` (v3 factory, SwapRouter02, QuoterV2, the USDC/EURC pool), `bridge` (LI.FI; `contract` null = quote only), `marketplace` and `erc8183` (null on Base Sepolia). A feature a chain lacks is `null`, and the product hides it.
- `abi/`: our contract ABIs, written by `sc/script/export-abi.sh`. Re-run it after any interface change.
- Our own addresses are not here: they are in `sc/deployments/<chainId>.json`, written by the deploy script.

## Consumers

- Backend: `apps/be/src/chain.ts` (`loadChain`, `CHAIN` env, default `base-sepolia`; `publicChainInfo()` feeds `GET /v1/chain`).
- Engine: `engine/src/chainTools.ts` (`chain()`).
- Web app: reads `GET /v1/chain` at runtime (`apps/fe/src/lib/chain.ts`), never this file.
- Deploy: `deploy/deploy.sh` ships `chains/` and `sc/deployments/` with every release.

## Rules

- Every address must have contract code on its chain before it goes in (`cast code <addr> --rpc-url <rpc>`). Record the check date in the commit that adds an address.
- Never guess an address or a URL pattern from a truncated note: copy it from the official source and say which in the commit.
- Adding a chain: entry here, RPC and Etherscan entries in `sc/foundry.toml`, deploy with `sc/script/Deploy.s.sol`, set `CHAIN`.
