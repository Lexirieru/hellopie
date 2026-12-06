# HelloPie contracts (`sc/`)

Solidity contracts for Base (Base Sepolia today, Base mainnet later), built with Foundry and OpenZeppelin 5.7 (upgradeable). Both are UUPS proxies with
ERC-7201 namespaced storage, and every deploy and upgrade goes through `openzeppelin-foundry-upgrades`, which
checks upgrade safety and storage layout before anything is sent.

| Contract | What it does |
|---|---|
| `MindRegistry` | Mind ↔ owner ↔ wallet (the owner's Bloxchain governed account the Mind operates) ↔ skills, plus the Mind's ERC-8004 agent id. The `selfAgentId` field is a legacy slot from the earlier design and is left unset; the Mind's ENS subname is its second identity and lives on ENS, not here. A priced skill is paid in an allowlisted stablecoin from the owner to the publisher on equip. No custody. |
| `Credits` | Prepaid pay-as-you-go balance (the OpenRouter model). Top up with a dollar stablecoin and get micro-USD credits (1e6 = $1). The engine's biller charges actual usage. Each account sets its own daily cap, every charge is capped per call, and unused credits can be withdrawn at any time, even while paused. |

## Credits: how money moves

1. **Top up.** `deposit(token, amount, account)` after an `approve`, from an EOA or from the Mind's Bloxchain governed account (the Mind role may call
   `Credits.deposit` and ERC-20 `approve`, both on the account's whitelist).
   Or pay over x402 with `Credits` as the PayTo address; the biller then calls
   `creditExternal(account, token, amount, ref)`, which only succeeds if the contract holds that many tokens it
   has not accounted for yet (no unbacked credits), and each `ref` (settlement tx / payment id) works once.
2. **Use.** The engine meters each run (input, output and cached tokens × the model's price) and calls
   `charge(account, credits, ref)` or `chargeBatch`. A charge fails if it is over the balance, over the account's
   daily cap (`setDailyCap`, default `DEFAULT_DAILY_CAP`), over `maxChargePerCall`, or reuses a `ref`.
3. **Withdraw.** `withdraw(token, credits, to)` pays unused credits back in any token the contract holds a
   reserve of. Revenue goes to the treasury with `withdrawRevenue`.

Invariant (fuzz-tested): for each token, `reserve == its share of totalCredits + revenue`, and the contract's
token balance is at least the reserve.

Only dollar stablecoins are accepted (USDC on Base). EURC is swapped to USDC on Uniswap v3 before topping up.

## Commands

```sh
forge build
forge test            # unit + fuzz tests
forge fmt --check
```

Upgrade-safety validation runs `npx @openzeppelin/upgrades-core` (needs Node and `ffi = true`, already set).
If it complains about duplicate contracts, run `forge clean` first.

### Deploy (Base Sepolia first)

```sh
cp .env.example .env   # fill PRIVATE_KEY, BILLER, CREDIT_TOKENS, ETHERSCAN_API_KEY
source .env
forge clean
forge script script/Deploy.s.sol --rpc-url base_sepolia --broadcast --verify
```

Addresses land in `deployments/<chainId>.json`, and the broadcast record in `broadcast/`. `--verify` verifies
the implementations and proxies on Basescan through the Etherscan v2 API (one key covers 8453 and 84532).
To verify by hand:

```sh
forge verify-contract <impl> src/Credits.sol:Credits --chain base-sepolia --watch   # chain name, not the RPC alias
```

### Upgrade

```sh
PROXY=<proxy> CONTRACT=CreditsV2.sol REFERENCE=Credits.sol \
  forge script script/Upgrade.s.sol --rpc-url base_sepolia --broadcast --verify
```

## Networks

| Network | Chain id | RPC | Explorer |
|---|---|---|---|
| Base Sepolia | 84532 | https://sepolia.base.org | https://sepolia.basescan.org |
| Base mainnet | 8453 | https://mainnet.base.org | https://basescan.org |

## Deployed

### Base Sepolia (84532), deployed 6 Dec 2026

All four contracts are verified on Basescan (the proxies show as ERC-1967 proxies pointing at their implementations).
Record: `deployments/84532.json`; broadcast: `broadcast/Deploy.s.sol/84532/run-latest.json`.

| Contract | Proxy | Implementation |
|---|---|---|
| `MindRegistry` | [`0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB`](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB) | [`0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4`](https://sepolia.basescan.org/address/0x27BE0f674f69D1C056F149eCee2bb9D0e4E131a4) |
| `Credits` | [`0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc`](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc) | [`0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69`](https://sepolia.basescan.org/address/0xEDa0B8A55CFA65f14E7B706e24020593DDD59E69) |

- Admin (`DEFAULT_ADMIN_ROLE`, `UPGRADER_ROLE`, `PAUSER_ROLE`), `MindRegistry` owner and treasury: the dev deployer
  `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E`. No `ADMIN` handover yet.
- Biller (`BILLER_ROLE`, granted in `initialize`): `0x5254B868Bc9fF31D4139fB26E1870234161A88C3`.
- Deploy block 67909927. Transactions: `MindRegistry` impl `0x95810acf…`, proxy `0x19dc871e…`; `Credits` impl
  `0x6b01c5b0…`, proxy `0x46c1732f…`; `Credits.setToken(USDC)` `0x9b4b2a7f…`; `MindRegistry.setPriceToken(USDC)`
  `0x1112fc67…` (full hashes in `deployments/84532.json`).

Base mainnet: not deployed.

Accepted top-up token on Base Sepolia: USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` (6 decimals).
Default limits: $20/day cap per account, $2 max per charge.
