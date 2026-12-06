# On-chain proofs

Every transaction below was sent by HelloPie's own scripts against public testnets (Base Sepolia 84532, Ethereum Sepolia 11155111). Receipts are written by the scripts to `apps/be/scripts/out/` (gitignored). Each hash links to its explorer.

- Base Sepolia explorer: https://sepolia.basescan.org
- Ethereum Sepolia explorer: https://sepolia.etherscan.io

Actors:

| Role | Address |
|---|---|
| Owner EOA (dev wallet) | `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` |
| Broadcaster / relayer (pays gas for the governed account) | `0x17A4F317424D3562BD78BEE2FC72B8d9698E11ec` |
| Recovery | `0x0EdB51213060294481bfD6Df1dB8B6A641ee3117` |
| HelloPie `Credits` proxy (Base Sepolia) | `0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc` |
| HelloPie `MindRegistry` proxy (Base Sepolia) | `0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB` |

## 1. Bloxchain (Mind wallet = governed account)

### Setup through the backend API, 6 Dec 2026 (batch gas sized per action)

The product path, not a script shortcut: SIWE login as the owner EOA, `POST /v1/minds`, `GET …/wallet/plan`, the owner mints with `cloneBlox` (the four arguments from the plan), then `POST …/wallet/setup` and `POST …/wallet/setup/submit` (owner signs each EIP-712 step) until `done`; `GET …/wallet` answers `status: active` and `holdsMindRole` is true. Both full batches (guard: 9 actions with `Credits.deposit`; role: 13 actions) went through in one step each with the gas from `batchGas` in `apps/be/src/bloxchain.ts`.

Governed account: [`0xdA9036074C265bcB99bE06828F024C791A0612F2`](https://sepolia.basescan.org/address/0xdA9036074C265bcB99bE06828F024C791A0612F2). Mind key: `0xf1d8d0B4de0df6399C6001cC4c76c985bFbd8A51`.

| Step | What it proves | Gas used / limit | Tx |
|---|---|---|---|
| Mint | Owner clones the account from the official BasicFactory with the plan's arguments | 16,152,497 / 16,777,216 | [0x2de3e4ca…3b5d](https://sepolia.basescan.org/tx/0x2de3e4cabbeb733ccd20c8354e343ca90134e261430e5ea831ca4083884a3b5d) |
| Guard batch (API step 1) | Full guard batch in one tx: register `approve`, `exactInputSingle`, `Credits.deposit`; whitelist USDC, EURC, SwapRouter02, Credits. Inner limit 3,200,000 | 3,488,665 / 7,300,000 | [0xcfd331c6…7786](https://sepolia.basescan.org/tx/0xcfd331c6fd5f98c9abfa13c1d3f1313cb94c46131156fd101e0477694f8d7786) |
| Role batch (API step 2) | Full role batch in one tx: `HELLOPIE_MIND` with the Mind key, grants incl. `Credits.deposit`, review grants. Inner limit 4,400,000 | 5,273,004 / 10,100,000 | [0x1c0d00eb…9a38](https://sepolia.basescan.org/tx/0x1c0d00eb00057946c25a4e83c699e202d93d10d7713d82b3d9b1fa9823cf9a38) |
| Fund | Owner sends 0.02 USDC to the account | 62,147 / 62,976 | [0x6d596992…51e5](https://sepolia.basescan.org/tx/0x6d596992911918823914308561831cd564e7cc0023d8aba2b1576419110351e5) |
| Payment (internal wallet route) | `POST /internal/v1/wallet/send_payment` 0.01 USDC to the owner; status `sent` | 489,406 / 568,533 | [0xd5a8398d…96ca](https://sepolia.basescan.org/tx/0xd5a8398dbac412423a462c8ad3f9ac8d24f60e75696256e33d68b2e2b74096ca) |

### Run of 6 Dec 2026, with Credits (`apps/be/scripts/bloxchain-demo.ts`)

Governed account: [`0xd5246F6910e61a98eC13aeE69a04bC7472E7530c`](https://sepolia.basescan.org/address/0xd5246F6910e61a98eC13aeE69a04bC7472E7530c) (BasicAccount clone from Bloxchain's BasicFactory; owner = owner EOA, broadcaster = relayer, time lock 86400 s). Mind key: `0x3E1E425Ad65c0F6e2813553A72AE49B47784b499`. Supplier: `0xdfbf08a25a7f6FB6C45b39ea6CF003EA31F63c19`.

| Step | What it proves | Tx |
|---|---|---|
| Mint | Account cloned from the official BasicFactory | [0x3a292b65…f4d17c](https://sepolia.basescan.org/tx/0x3a292b655a8cf3d2eeee95326188c4c40ea29a59619969d7a4abdfed30f4d17c) |
| Guard batch (part 1) | Owner-signed: register `approve` and `exactInputSingle`, whitelist USDC, EURC (transfer, approve) and SwapRouter02 | [0x9d5cfa9a…0e837](https://sepolia.basescan.org/tx/0x9d5cfa9a4ba5610c97b33975cc22183c22860fad64462c3f28f6afd80190e837) |
| Guard batch (part 2) | Owner-signed: register `Credits.deposit`, whitelist the Credits proxy | [0xa521eaed…30351](https://sepolia.basescan.org/tx/0xa521eaedb876c005229f40dd1ca889dfc6013c182c6145851f9dd2df18630351) |
| Role batch (part 1) | Owner-signed: create `HELLOPIE_MIND` with the Mind key, grants for transfer/approve/swap, review grants | [0xe9e6acb6…a334](https://sepolia.basescan.org/tx/0xe9e6acb60224fac41b2a3a087184bc1e8649f52875462ce8ead126aaec65a334) |
| Role batch (part 2) | Owner-signed: grant `Credits.deposit` to `HELLOPIE_MIND` (sign) and the broadcaster (execute) | [0xd97fbd76…e2e5](https://sepolia.basescan.org/tx/0xd97fbd7645c51229c7e9a38e63b2c03d03d8f0d369d10b8c4d8121e4c288e2e5) |
| Fund | Owner sends 0.2 USDC to the account (plain transfer) | [0x7f74293c…89e9](https://sepolia.basescan.org/tx/0x7f74293ce9f29b25e55c16ce5a57a4f59918793b6170d4bf567e11e6220189e9) |
| Allowed payment | Mind key pays 0.01 USDC to the supplier through the role | [0x09b8b186…2d16](https://sepolia.basescan.org/tx/0x09b8b186bcdec40bff2e60724f70378b8b5d45fb7e187e67ef2f7de582742d16) |
| Allowed swap (Uniswap) | Mind key swaps 0.05 USDC to EURC on Uniswap v3 (0.05% pool), 0.046796 EURC lands at the supplier | [0xa831c24d…e32c](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c) |
| Rejected call | Mind key tries `transfer` on WETH `0x4200…0006`; reverted on chain with `TargetNotWhitelisted(target=WETH, functionSelector=0xa9059cbb)` | [0x42ee770b…1b1a](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a) |
| Top-up: approve | Mind key approves 0.05 USDC to Credits | [0xa3fc41e9…8059](https://sepolia.basescan.org/tx/0xa3fc41e9eed1ba76b9938ad4183d272c2e3d423e9540d51bd8e478a30cbd8059) |
| Top-up: deposit | Mind key calls `Credits.deposit(USDC, 50000, owner)`; owner's credit balance on Credits went 0 → 50000 micro-USD (read with `Credits.balanceOf`) | [0x4ba86eea…c7d2](https://sepolia.basescan.org/tx/0x4ba86eea49979ec6e00e9df9a213e75c9ab1cc34ac6010698b6e6c8c548bc7d2) |
| Review opened | Time-locked 0.02 USDC transfer request (txId 10) | [0xfa8a5a46…d409](https://sepolia.basescan.org/tx/0xfa8a5a46238a416d91e80bc5e94ab88c498791208fbaa92e457a6282fc4d9409) |
| Review approved | Owner approves txId 10 by EIP-712 signature; relayer submits; transfer executes | [0x35d07f01…44c2](https://sepolia.basescan.org/tx/0x35d07f0194571da7263881e832e80a2ba540ea115a4a7bb57cbe133a610144c2) |
| Review opened (to cancel) | Time-locked 0.01 USDC transfer request (txId 11) | [0xd222ae61…43e2](https://sepolia.basescan.org/tx/0xd222ae61338e4a008d9952ed02fba933a625e266b15ab49df917696b15eb43e2) |
| Review canceled | Owner cancels txId 11 by signature; supplier USDC balance unchanged | [0x18791ef3…5a24](https://sepolia.basescan.org/tx/0x18791ef3cb818dc1c336dfefc46b28b28635ff26ea300c86c2a0897d68f15a24) |

End state read on chain after the run: account 0.07 USDC; supplier 0.03 USDC and 0.046796 EURC; owner credits on Credits 50000 (0.05 USD).

Failed attempts in the same session (both out of gas, no state change), kept because they show why the batches were split here. The fixed 3M / 5M limits behind them were replaced by per-action sizing the same day (see the API run above, one step each):

| Tx | Why |
|---|---|
| [0x2c547c64…49cf](https://sepolia.basescan.org/tx/0x2c547c64d21c83c214fc6b92f834eab636d7ec3292e1d394e03c86d2046f49cf) | Full guard batch including Credits: 2,909,377 of the 3,000,000 gas limit used, reverted |
| [0xbaca473d…3311](https://sepolia.basescan.org/tx/0xbaca473dffaee5c8e25cb0ab8421567fcc23056eb6e763622bab53468a063311) | Full role batch including Credits: 4,848,012 of the 5,000,000 gas limit used, reverted |

### Earlier run of 5 Dec 2026, before Credits was deployed

Governed account: [`0xE7DCc4f8324676aD427669C646De49eD28078406`](https://sepolia.basescan.org/address/0xE7DCc4f8324676aD427669C646De49eD28078406). `Credits.deposit` was not whitelisted on this account.

| Step | Tx |
|---|---|
| Mint | [0x29d7547d…bb29](https://sepolia.basescan.org/tx/0x29d7547dbd43fa4c975617e3cb498076442c5474c1e968c0ac88451f3425bb29) |
| Guard batch | [0xdd98c9b7…a0](https://sepolia.basescan.org/tx/0xdd98c9b7a7a8a1c497106bc4bbdc86e83c3a2b586df03c6a2851c4f47ac655a0) |
| Role batch | [0x560f89c6…8e](https://sepolia.basescan.org/tx/0x560f89c6bdc5cf4c092b05fd066bdb5251e63dc07550d34eafc7f2662953da8e) |
| Allowed payment (0.01 USDC) | [0xa6abb07a…79dc](https://sepolia.basescan.org/tx/0xa6abb07a6aea03dfa5e23e3a5793eee1fb05bd2c366a3db919fe79344f9379dc) |
| Allowed swap (0.05 USDC → EURC) | [0xb6e49559…0215](https://sepolia.basescan.org/tx/0xb6e49559055d310af2c718c77bb805235b616628fd06bd35a42fa7b5bf320215) |
| Rejected WETH transfer | [0xabbf9730…8eb6](https://sepolia.basescan.org/tx/0xabbf9730f78c17de27ccd5b91ce04023018a1641df29914a2e4c07c8fd1b8eb6) |
| Review opened (0.02 USDC) | [0xbfbf9710…d9b](https://sepolia.basescan.org/tx/0xbfbf97109cb5a8df04e1093518e6fb112b6aab28b817369a3ca30ff55525bd9b) |
| Review approved | [0x28d9a85c…c66f](https://sepolia.basescan.org/tx/0x28d9a85cb30bff6eac6416459f327d814e52ab000d38dcfdafb8f4fad1dcc66f) |

## 2. Uniswap

### Swap through the Mind role

See "Allowed swap" above: [0xa831c24d…e32c](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c) (6 Dec) and [0xb6e49559…0215](https://sepolia.basescan.org/tx/0xb6e49559055d310af2c718c77bb805235b616628fd06bd35a42fa7b5bf320215) (5 Dec). Both use SwapRouter02 `exactInputSingle` on the USDC/EURC 0.05% pool, quoted with QuoterV2 first.

### Paid quote over x402 (`POST /v1/x402/fx-quote`)

Backend run locally (6 Dec 2026) with `X402_PAY_TO` = owner EOA. Client: a fresh payer `0x111D2c0935f2cF4873AAE8864f8479962Cc5F26e` funded with 0.05 USDC, signing with the backend's own `signExactX402` (`apps/be/src/agentWallet.ts`), header `x-agent-ens: treasury.axel.hellopie.eth`.

1. Unpaid request → `402` with a v2 challenge: `exact`, `eip155:84532`, amount 10000 (0.01 USDC), asset USDC, payTo owner EOA.
2. Paid request (`PAYMENT-SIGNATURE`) → `200` with the quote: 10 USDC → 9.348542 EURC (rate 0.9348542, fee tier 500, source Uniswap v3), and `PAYMENT-RESPONSE` `success: true`.

| Step | Tx |
|---|---|
| Fund payer with 0.05 USDC | [0xf2d9e1d8…f481](https://sepolia.basescan.org/tx/0xf2d9e1d83da918b1859874da63988bef409cb7590cf88076c6f2c733fc95f481) |
| x402 settlement (facilitator, 0.01 USDC payer → owner) | [0x09540fca…b734](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734) |

## 3. ENS (Ethereum Sepolia, ENSv2) and ERC-8004

### ERC-8004 agent id (Base Sepolia)

Identity registry `0x8004A818BFB912233c491871b3d84c89A494BD9e`. Agent id **11074**, owner = owner EOA, agent URI = a `data:application/json;base64` registration file naming `treasury.axel.hellopie.eth`.

| Step | Tx |
|---|---|
| `register(string)` | [0x742031ba…1b6c](https://sepolia.basescan.org/tx/0x742031baa4cfee15249ff019fe78f603a30d981df5cb297df929278645f11b6c) |

### `treasury.axel.hellopie.eth` → governed account `0xd5246F…530c` (6 Dec 2026, `apps/be/scripts/ens-demo.ts`)

Resolver `0x7a3135379fa3fa0d3C421dEF279A15c753157D84`; parent `axel.hellopie.eth` (registry `0x38B43cf3B020CcA8ec20D1533894f52A7890dfE0`, already existed).

| Step | What it proves | Tx |
|---|---|---|
| Resolver deploy (records in `initialize`) | The Mind's own resolver with class, agent-context, agent-endpoint[web], addr on Base Sepolia, accounts[84532], payment-preference, agent-registration for id 11074 | [0xbc249b08…dd5a](https://sepolia.etherscan.io/tx/0xbc249b0827c68783665b396dc8de4ec8777816a968e33e4b029bda493221dd5a) |
| Subname register | `treasury` under `axel.hellopie.eth` pointing at that resolver | [0x9da176ce…fdb7](https://sepolia.etherscan.io/tx/0x9da176ce41c7d22f08b629e6d4d92cc34ad69afb8a1af836784c9ebc7f10fdb7) |
| Fund Mind key (0.00005 ETH) | Gas for the Mind key's one transaction | [0x22977af0…d722](https://sepolia.etherscan.io/tx/0x22977af0c409aa25fbb37f0f775771ab676f3883079ae4cfb15b9c05db01d722) |
| EAC edit | The Mind key (holds only SET_TEXT on its own resolver) updates its own `agent-endpoint[web]` | [0x26c9cdf6…8491](https://sepolia.etherscan.io/tx/0x26c9cdf6540963edeb7d78f60a48eded53797877c8bf8487dd5dd330c74c8491) |
| EAC refusal | The same key's `setText` on the parent's resolver reverts in simulation (no tx sent; viem reports only "reverted", the error name was not decoded) | — |

Resolution through the Universal Resolver `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` (stock viem, read 6 Dec 2026):

| Record | Value |
|---|---|
| resolver | `0x7a3135379fa3fa0d3C421dEF279A15c753157D84` |
| `class` | `Agent` |
| `agent-endpoint[web]` | `https://hellopie.example/minds/treasury?v=2` |
| addr, coin type for 84532 | `0xd5246f6910e61a98ec13aee69a04bc7472e7530c` |
| data `accounts[84532]` | ABI-encoded `0xd5246f6910e61a98ec13aee69a04bc7472e7530c` |
| data `payment-preference` | ERC-7930 USDC + EURC on 84532 |
| `agent-registration[0x0001000003014a34148004a818bfb912233c491871b3d84c89a494bd9e][11074]` | `1` |

Note: `agent-context` and `description` still say "Payments" because `ens-demo.ts` hard-codes the Mind name `Payments` in `mindRecordCalls`.

### `payments.axel.hellopie.eth` → earlier account `0xE7DCc4…8406` (5 Dec 2026)

Resolver `0x410144b3322212614Ec17842EA9Ff6D1B40eC01D`.

| Step | Tx |
|---|---|
| `axel.hellopie.eth` registry deploy | [0x858dc774…991f](https://sepolia.etherscan.io/tx/0x858dc7743e8cd45a6997d59c4d5781b2d94e4e9888fc135f56f451764fed991f) |
| `axel.hellopie.eth` register | [0x53acc9e6…d0a2](https://sepolia.etherscan.io/tx/0x53acc9e654ec30d7203d9b25429f7a16c24427b8b8d02dea0dc79a271701d0a2) |
| Resolver deploy | [0x87accd93…df99](https://sepolia.etherscan.io/tx/0x87accd934ff08591d736f72eedde7d73fbbfbbb28e0b8d6056587377b52edf99) |
| Subname register | [0xedff7039…c043](https://sepolia.etherscan.io/tx/0xedff703985e572f97e299120f87003bb25159d0566213d0e00a4f94fcf82c043) |
| EAC edit by the Mind key | [0x70a48fca…2032](https://sepolia.etherscan.io/tx/0x70a48fca7874f8fc2b3421a59b2923101e73999092f30a111e7fa2eb63ab2032) |

## 4. Basename `hellopie.basetest.eth` (Base Sepolia)

Addresses from the [base/basenames README](https://github.com/base/basenames) (Base Sepolia and Sepolia tables, read 6 Dec 2026); each has code (`cast code`). The base registrar's `baseNode()` equals `namehash("basetest.eth")` (`0x646204f0…47c6`).

| Contract | Address |
|---|---|
| Registry | `0x1493b2567056c2181630115660963E13A8E32735` |
| BaseRegistrar | `0xa0c70ec36c010b55e3c434d6c6ebeec50c705794` |
| UpgradeableRegistrarController (proxy, used) | `0x82c858CDF64b3D893Fe54962680edFDDC37e94C8` |
| RegistrarController (legacy) | `0x49ae3cc2e3aa768b1e5654f5d3c6002144a59581` |
| UpgradeableL2Resolver (proxy, used) | `0x85C87e548091f204C2d0350b39ce1874f02197c6` |
| L2Resolver (legacy) | `0x6533C94869D28fAA8dF77cc63f9e2b2D6Cf77eBA` |
| ReverseRegistrar | `0x876eF94ce0773052a2f81921E70FF25a5e76841f` |
| Price Oracle | `0x2b73408052825e17e0fe464f92de85e8c7723231` |
| L1Resolver (Ethereum Sepolia) | `0x084D10C07EfEecD9fFc73DEb38ecb72f9eEb65aB` |

Registration (`apps/be/scripts/basename-setup.ts`): `registerPrice("hellopie", 1 year)` = 0.0009997724755728 ETH. One `register` call, owner = owner EOA, resolver = UpgradeableL2Resolver, records written in the same call.

| Step | Tx |
|---|---|
| `register` (1 year, addr + description + url) | [0x54e26f4c…7a4e](https://sepolia.basescan.org/tx/0x54e26f4c1c3521c6665b241285c592a3b4ac183ed79d77108d741a67f2607a4e) |

Resolution on Base Sepolia (registry + L2 resolver, read 6 Dec 2026):

| Record | Value |
|---|---|
| owner | `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` |
| resolver | `0x85C87e548091f204C2d0350b39ce1874f02197c6` |
| addr (coin type 60) | `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` |
| addr (coin type 2147568180, Base Sepolia) | `0x56a2950dde6b1040d1dcc4b4c4fc314bd56efb0e` |
| `description` | `HelloPie: AI agents (Minds) that pay from Bloxchain governed accounts on Base` |
| `url` | `https://github.com/Lexirieru/hellopie` |

Resolution from L1 Sepolia: **not working (6 Dec 2026).** The Sepolia Universal Resolver `0xeEeE…EeEe` returns resolver `0x322B7581cA210a69c6D0e0D7c88a7688D2789Cb0` for `hellopie.basetest.eth` and null records. Calling the Basenames L1Resolver directly triggers CCIP-Read to `https://api-entry-gateway-development.cbhq.net/api/v1/subdomain/resolver/resolveDomain/{sender}/{data}` (its `url()`), and that host does not resolve in DNS (no answer from 1.1.1.1 or 8.8.8.8). So the name resolves on Base Sepolia only.

## 5. Web app E2E through the browser (6 Dec 2026, `docs/e2e-report.md`)

Test owner `0x23333ecf37A322F9c95c2C0FC97F220655a9975F` signing from a local test signer; Mind `pennye2e`, governed account `0x3e176f8d8994f64a8e4ec3d5dedf73fd5d07f7d8`, recovery `0x0EdB51213060294481bfD6Df1dB8B6A641ee3117`. Base Sepolia unless marked.

| Step | Tx |
|---|---|
| Fund owner, 0.0006 ETH (dev wallet) | [0x81d26b9f…3312](https://sepolia.basescan.org/tx/0x81d26b9f4d9385a145c4cfabc608b7b36b8e4f81a40510bdb71570a7233f3312) |
| Fund owner, 1.0 USDC (dev wallet) | [0xf36b7d96…338d](https://sepolia.basescan.org/tx/0xf36b7d9624bddd294614dec120fc86c6bf993f0c66fb600a59947c8439bf338d) |
| Credits top-up 0.3 USDC: approve | [0x4af256b0…ad9d](https://sepolia.basescan.org/tx/0x4af256b0017b73903c02ad0f80d424fa915db0c7d45fe6aa4a9cd78833faad9d) |
| Credits top-up: `deposit` | [0xf0713298…f0a1](https://sepolia.basescan.org/tx/0xf07132980eded2a54c4d29ea562bc8ed1dcf242a3ad9aafa0a0330816daff0a1) |
| `Credits.charge` 683 micro (biller) | [0x8f2b684c…11b2](https://sepolia.basescan.org/tx/0x8f2b684c6bdf7b13f0da6cc6169d1e8e2b0e871189a352a6c0dd30740a7511b2) |
| `Credits.charge` 4898 micro | [0xd21e0c20…0a31](https://sepolia.basescan.org/tx/0xd21e0c2057a6102f763252d4e33cbe47868b88e8c55b30d12ce3df001ca40a31) |
| `Credits.charge` 7278 micro | [0x7514772d…014a](https://sepolia.basescan.org/tx/0x7514772dbb5a2db9d2043fa3cd4ea2c5df2f7c916c7c76727769c57cc69e014a) |
| `Credits.charge` 1955 micro | [0x9a98ff36…bab7](https://sepolia.basescan.org/tx/0x9a98ff36d580f0e93eb3e66affa0b5332ef5388caebaf16501133c2785bebab7) |
| `Credits.charge` 8244 micro | [0xabe4729b…340e](https://sepolia.basescan.org/tx/0xabe4729b502678e4d139389e958a965c4959281cd765182c3ce6208a6051340e) |
| `cloneBlox` mint (owner) | [0x7fa50c60…07e0](https://sepolia.basescan.org/tx/0x7fa50c60374e5194dc015267d7f60c3c5123843935218c67335e95a487be07e0) |
| Guard batch (relayer, 3,488,639 gas) | [0xf75b9d67…eb3b](https://sepolia.basescan.org/tx/0xf75b9d671165613359d8d15539e06098f9724fb3165e1c4335a5b93858f4eb3b) |
| Role batch (relayer, 5,273,016 gas) | [0x195d4749…3ed2](https://sepolia.basescan.org/tx/0x195d47492f90b9e1702043caf266ae19da444143c1e43a9178158781555b3ed2) |
| ERC-8004 register, agent #11075 (owner) | [0x2e07ed11…39cf](https://sepolia.basescan.org/tx/0x2e07ed11055610331bc6e4a8d8fc86a90e16c1766cef2b5da40690f0a33539cf) |
| Fund Mind, 0.6 USDC (owner) | [0x1dc98632…b045](https://sepolia.basescan.org/tx/0x1dc986325d897cbe667205fd3c55c608806e822d0e8b2406fa5839bd018cb045) |
| Mind pays 0.05 USDC after chat approval | [0x40687722…2069](https://sepolia.basescan.org/tx/0x40687722de6ef7437300aa5239a52ba826c21a7e0dcbe4331dc7ce292de32069) |
| 0.2 USDC over review: time-locked request A | [0x7d8d655e…e3a3](https://sepolia.basescan.org/tx/0x7d8d655e4631631e29ddcea7bffd5ce5a52038878b6c1ae2ad5ef8050922e3a3) |
| Request A approved by owner, 0.2 USDC sent | [0x06946845…55cd](https://sepolia.basescan.org/tx/0x0694684571c4a78cb75a539b094ebc042bc017e6bcfcce0db170e5d4fbbd55cd) |
| 0.2 USDC over review: time-locked request B | [0xb567d501…ca3e](https://sepolia.basescan.org/tx/0xb567d50157f820169b8fb30f2e4a206dc7d7aeb4d368fbdc77ba29f0eaf8ca3e) |
| Request B canceled by owner (no money moved) | [0x791fc1f7…7286](https://sepolia.basescan.org/tx/0x791fc1f757c545847f4bb8958d0587f64ca3c6caa34f4b84aaa7abf2164f7286) |
| Uniswap swap 0.05 USDC -> 0.046796 EURC through the Mind role | [0xfdc6c7dd…f749](https://sepolia.basescan.org/tx/0xfdc6c7dd8d448d9328ec08cd8137ab1c3d5f9b7b49b88433567fafc9d343f749) |
| ENS `pennye2e.e2etest1206.hellopie.eth`, last tx (Ethereum Sepolia) | [0xf8846cd8…5c19](https://sepolia.etherscan.io/tx/0xf8846cd8089d09d5ac3a8f900fe3be5bf0a0c8965c8a25dff6e6197abdc85c19) |

The other Ethereum Sepolia transactions of that ENS name came from the same dev wallet (0x5e043b04…, 0xf6a664a4…, 0xd57d5f17…; full hashes not kept). The name resolves through the Universal Resolver: addr(84532) = the governed account, `class` = Agent, `description`, `agent-endpoint[web]`; `agent-endpoint[mcp]` is empty because `MCP_BASE_URL` was not set.
