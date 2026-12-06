# CLAUDE.md — sc/

Solidity contracts for Base (Base Sepolia today): `MindRegistry` and `Credits`. Owner: Axel. Interface, commands and deploy steps are in `README.md`.

**Update this file and `README.md` in the same change whenever the interface, commands, deployed addresses or library versions change.** Root rules in `/CLAUDE.md` also apply.

## Stack

- Foundry (forge 1.7.x), solc **0.8.28**, `evm_version = cancun`, optimizer 200 runs.
- OpenZeppelin `openzeppelin-contracts` and `openzeppelin-contracts-upgradeable` **v5.7.0**, `openzeppelin-foundry-upgrades` v0.4.4 (git submodules in `lib/`). Do not bump during the hackathon.
- Use the `evm-foundry` and `solidity-auditor` skills; run the auditor before a mainnet deploy.

## Deployed

- **Base Sepolia (84532), 6 Dec 2026**, all four contracts verified on Basescan; record in `deployments/84532.json` (addresses, implementations, block, txs) and `broadcast/Deploy.s.sol/84532/`.
  - `MindRegistry` proxy `0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`, impl `0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4`.
  - `Credits` proxy `0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`, impl `0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69`.
  - Admin, `MindRegistry` owner and treasury: dev deployer `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` (no `ADMIN` handover yet). Biller: `0x5254B868Bc9fF31D4139fB26E1870234161A88C3` (key in `apps/be/.env`). Token: USDC only. Limits: $20/day, $2/charge.
- Base mainnet: not deployed.
- `forge verify-contract` takes `--chain base-sepolia` (or `84532`), not the `base_sepolia` RPC alias.
- `MindRegistry.selfAgentId` is a legacy field from the earlier design; it stays (storage layout) and is left 0. The Mind's ENS subname lives on ENS.

## Conventions

- **Upgradeable, always.** UUPS (`UUPSUpgradeable`), `_disableInitializers()` in the constructor, state in an ERC-7201 namespaced struct (`@custom:storage-location`), never in plain state variables. Only append fields to the storage structs.
- Deploy and upgrade only through `script/Deploy.s.sol` / `script/Upgrade.s.sol` (OpenZeppelin `Upgrades`), never with a raw `new ERC1967Proxy` on a real network.
- **Every deployed contract is verified** on Basescan (`--verify`, Etherscan v2 key). A deploy without verification is not done.
- Custom errors, events for every state change, `SafeERC20`, `ReentrancyGuardTransient` on functions that move tokens; effects before interactions.
- `Credits`: credits are micro-USD (6 decimals); only dollar stablecoins; withdrawals must keep working while paused; never add a path that mints credits without a matching token reserve.
- Base Sepolia first. **Mainnet deploys, upgrades and role changes need Axel's explicit approval each time.**
- Mainnet transactions the product sends must carry the ERC-8021 attribution tag `hellopie` (`/CLAUDE.md`). Admin deploys do not need it.
- `.env` holds `PRIVATE_KEY`; never print, log or commit it.
