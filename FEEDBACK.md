# Builder feedback

Feedback from building HelloPie during ETHGlobal Agentic Markets (December 2026). Every item comes from something we hit while writing or running the code in this repo. The transactions behind it are in [docs/proofs.md](docs/proofs.md). Each item says what happened, what we expected, and what we suggest.

Versions used: `@bloxchain/sdk` 2.0.2, `@bloxchain/contracts` 2.0.0, viem 2.58.8. Networks: Base Sepolia (84532) for money, Ethereum Sepolia (11155111) for ENS.

## Bloxchain

How we use it: each AI agent ("Mind") acts from its owner's BasicAccount, cloned from the official BasicFactory on Base Sepolia. The owner's EOA owns the account. HelloPie's backend relayer is the broadcaster and pays gas. The Mind's own key sits in a custom role, `HELLOPIE_MIND`, that may only sign request-and-approve meta-transactions for four selectors on four whitelisted targets: USDC and EURC `transfer`/`approve`, Uniswap SwapRouter02 `exactInputSingle`, and our `Credits.deposit`. Large transfers go through a time-locked request that the owner approves or cancels by signature. Code: [`apps/be/src/bloxchain.ts`](apps/be/src/bloxchain.ts), [`apps/be/src/wallets.ts`](apps/be/src/wallets.ts).

### 1. The minimum time lock is 1 day

- **What happened:** `BasicAccount` enforces `MIN_TIME_LOCK_PERIOD = 1 days` (max 90 days) on `initialize` and on every update, so a mint with a shorter period reverts with `InvalidTimeLockPeriod`. We mint with 86400 s (`chains/chains.json` `bloxchain.timeLockPeriodSec`).
- **What we expected:** a shorter period to be allowed for review-before-settle on small payments, or at least on testnets. Our flow is "pay a supplier tonight; the owner reviews anything large". A one-day floor means a reviewed payment cannot settle the same evening without the owner's approval, even when that was the intent.
- **Suggestion:** state the bound in the SDK docs next to `cloneBlox`, and consider a lower floor (for example 5 to 15 minutes) or a per-account choice. A testnet-only lower floor would also make demos and CI faster.

### 2. The meta-tx nonce is read from storage, so setup takes two rounds

- **What happened:** the signer's nonce lives in `signerNonces[signer]` and `createMetaTxParams` reads the current value. Our setup is two owner-signed batches (guard: register functions and whitelist targets; role: create `HELLOPIE_MIND` and grant it). Both are signed by the owner, so both would carry the same nonce if built together. We have to build the guard batch, have the owner sign it, broadcast it, wait for the receipt, and only then build the role batch. The owner signs twice, with a chain round trip in between (`nextSetupStep` in `apps/be/src/wallets.ts`).
- **What we expected:** a way to sign several meta-transactions up front, for example an explicit nonce parameter, or one call that carries both guard and role actions.
- **Suggestion:** let `createMetaTxParams` take an explicit nonce (current + n) so a client can prepare a sequence, or provide one combined setup meta-tx for the common "register, whitelist, create role, grant" flow.

### 3. Runtime-registered selectors must reference themselves in `handlerForSelectors`

- **What happened:** for the built-in `transfer` schema, the role permission names the request-and-approve handler in `handlerForSelectors`. For selectors we register at runtime (`approve`, `exactInputSingle`, `deposit`), the permission must instead list the selector itself; `addFunctionToRole` validates the list against the function schema (`_validateHandlerForSelectors`). The rule is in a NatSpec comment in `EngineBlox.sol` ("execution selectors must contain self-reference"), but not in the SDK guide. Our workaround is `handlersOf` in `buildRoleBatch`.
- **What we expected:** one rule for all functions, or an SDK helper that fills `handlerForSelectors` correctly from the schema.
- **Suggestion:** add `encodeAddFunctionToRole` helpers that read the schema and choose the handler list, and add a "registering a custom function and granting it" example to the docs.

### 4. `requestAndApproveExecution` needs permission on both the handler and the execution selector

- **What happened:** for the Mind's key to sign one ERC-20 `approve`, the role needs two grants: `SIGN_META_REQUEST_AND_APPROVE` on the request-and-approve handler selector, and the same action on `approve`'s selector. The broadcaster needs the matching `EXECUTE_META_REQUEST_AND_APPROVE` grants. Missing either grant ends in `NoPermission`; from the error alone it is hard to tell which grant is missing.
- **What we expected:** granting a function to a role to be enough to request it, or an error that names the missing selector.
- **Suggestion:** document the two-grant rule with a full example, and include the selector in the `NoPermission` error, or add a `canSign(role, handler, execution)` view to check a role before sending.

### 5. A failed inner call does not revert the outer transaction, so `eth_estimateGas` is unsafe for batches

- **What happened:** the inner execution runs as `target.call{gas: gasLimit}`. When the inner batch runs out of gas, the inner record ends `FAILED` and the outer transaction still succeeds. `eth_estimateGas` searches for the lowest gas limit at which the outer transaction succeeds, so it can return a limit where the inner batch fails. With fixed limits of 3M (guard) and 5M (role), both batches failed out of gas once `Credits.deposit` joined the whitelist: [guard, 2.91M of 3M](https://sepolia.basescan.org/tx/0x2c547c64d21c83c214fc6b92f834eab636d7ec3292e1d394e03c86d2046f49cf) and [role, 4.85M of 5M](https://sepolia.basescan.org/tx/0xbaca473dffaee5c8e25cb0ab8421567fcc23056eb6e763622bab53468a063311). Since then we check the inner outcomes in the receipt (`readInnerOutcomes`) after every broadcast.
- **What we expected:** a receipt that reads "success" to mean the action happened, or an SDK estimate that accounts for the inner call.
- **Suggestion:** add an SDK `estimateBatchGas(actions)` that simulates the inner call and returns both limits, and make `wait()` throw by default when an inner record is not `COMPLETED`. The pattern is easy to miss.

### 6. Batch gas sizing had to be measured by hand

- **What happened:** we measured on a Base Sepolia fork and on chain. A 9-action guard batch used 3.49M gas (1.26M inner); a 13-action role batch used 5.27M (1.69M inner). That is about 140k gas inner and 250k to 275k outer per action. The outer work (storing the tx record and its execution parameters) grows with the batch. We now size from the action count, at about twice the measurement: inner = 500k + 300k per action, outer = inner + 500k + 400k per action, capped at 15M (`batchGas` in `apps/be/src/bloxchain.ts`). With that sizing, both full batches went through in one step each ([guard](https://sepolia.basescan.org/tx/0xcfd331c6fd5f98c9abfa13c1d3f1313cb94c46131156fd101e0477694f8d7786), [role](https://sepolia.basescan.org/tx/0x1c0d00eb00057946c25a4e83c699e202d93d10d7713d82b3d9b1fa9823cf9a38)).
- **What we expected:** published gas figures per action type, or a helper that returns them.
- **Suggestion:** publish per-action gas figures for guard and role batches, and point out that the outer cost is larger than the inner cost. Under EIP-7825's 2^24 per-transaction cap, this limits a batch to about 20 actions, which builders should know before designing a setup.

### 7. The mint uses 96% of the per-transaction gas cap

- **What happened:** our `cloneBlox` mint used 16,152,497 gas of the SDK's 16,777,216 limit (`basicFactorySendGasLimit`, the EIP-7825 cap): [mint tx](https://sepolia.basescan.org/tx/0x2de3e4cabbeb733ccd20c8354e343ca90134e261430e5ea831ca4083884a3b5d). Any growth in initialization would push the mint over the cap on chains that enforce it.
- **What we expected:** a clone to be cheap. Clones usually cost a few hundred thousand gas.
- **Suggestion:** check what makes initialization this expensive (schema registration at init?). Consider lazy registration, or splitting initialization into a mint plus an optional setup call.

### 8. No ERC-1271, so x402 is paid from an EOA float

- **What happened:** x402's `exact` scheme on Base uses EIP-3009 `transferWithAuthorization`, which needs a signature from the payer. The governed account cannot sign (no `isValidSignature`), so it cannot be the payer. The Mind's key keeps a small USDC float of its own, which the owner tops up, and pays x402 sellers from that (`apps/be/src/agentWallet.ts`). That float is outside the account's guardrails. Only our backend cap check bounds it.
- **What we expected:** the governed account to pay x402 directly, under the same whitelist.
- **Suggestion:** add ERC-1271 to BasicAccount, validating a signature from a role holder for a whitelisted (token, selector) pair. That would let agent accounts pay x402, Permit2 and other signature-based protocols without a side wallet.

### 9. No on-chain amount limits, so caps are enforced in our backend

- **What happened:** the whitelist bounds which contract and function the Mind may call, but not how much. A Mind key that can call `USDC.transfer` can send the whole balance in one call. Our per-token daily caps and review threshold are a backend check before we broadcast (`checkSpend` in `apps/be/src/wallets.ts`), and we say so in the UI (`enforcedBy: { whitelist: "chain", caps: "backend" }`).
- **What we expected:** per-role or per-function spend limits (amount per period) on chain, since "agents with on-chain guardrails" is how the protocol describes itself.
- **Suggestion:** an amount guard on ERC-20 `transfer`/`approve` (per role, per token, per period), or a hook point where an account can plug in a parameter check before execution.

### 10. Decoding why a call failed needed an `eth_call` replay

- **What happened:** when a Mind call lands on chain and reverts (our demo of a rejected WETH transfer), the receipt carries no reason. We replay the transaction with `eth_call` on the block before and decode the error with the SDK's `ALL_ERROR_ABI` (`revertReason` in `apps/be/src/bloxchain.ts`). That gave `TargetNotWhitelisted(target=WETH, functionSelector=0xa9059cbb)` ([tx](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a)).
- **What we expected:** an SDK helper that explains a mined failure from its hash.
- **Suggestion:** add `explainTransaction(hash)` to the SDK, doing the replay and decode. `explainError` already covers errors thrown before sending.

### 11. `getWalletsInRole` and `getAuthorizedWallets`

- **What happened:** the SDK changelog announces "add getWalletsInRole method to BaseStateMachine", and some example ABIs in the SDK still carry `getWalletsInRole`. The current contract function, which the README uses, is `getAuthorizedWallets(roleHash)`. It is also permissioned, so we read it as the broadcaster (`holdsMindRole`).
- **What we expected:** one name, and a changelog entry for the rename.
- **Suggestion:** add the rename to the changelog, regenerate the example ABIs, and say in the docs which reads are permissioned and for whom.

### 12. `BasicFactory.cloneBlox` takes four separate arguments

- **What happened:** the mint call is `cloneBlox(address initialOwner, address broadcaster, address recovery, uint256 timeLockPeriodSec)`: four arguments, not a struct. It is easy to assume a config tuple, as in other factories. We check the signature against `@bloxchain/contracts/abi/BasicFactory.abi.json` in a test and send it to the web app as `mint.method`.
- **What we expected:** the signature in the docs next to the factory address.
- **Suggestion:** show the exact signature, and a viem `writeContract` example, on the official deployed addresses page.

## Uniswap

How we use it: Uniswap v3 on Base Sepolia, the USDC/EURC 0.05% pool. QuoterV2 `quoteExactInputSingle` gives the quote (an `eth_call`). SwapRouter02 `exactInputSingle` does the swap, called from the Mind's governed account (approve, then swap), so a Mind can pay a European supplier in EURC. We also sell the same quote to other agents over x402 at `POST /v1/x402/fx-quote`. Code: [`apps/be/src/uniswap.ts`](apps/be/src/uniswap.ts) (`quoteFx` line 67, `swapCalls` line 98), [`apps/be/src/agentTools.ts`](apps/be/src/agentTools.ts) (`fxSwap`), [`apps/be/src/x402Sell.ts`](apps/be/src/x402Sell.ts). Addresses: `chains/chains.json` `uniswap`.

### 1. Finding the right Base Sepolia addresses and the funded pool

- **What happened:** we needed four addresses (factory `0x4752…aD24`, SwapRouter02 `0x94cC…2bc4`, QuoterV2 `0xC529…5E27`, and the pool) and had to confirm by RPC which fee tier actually had liquidity for USDC/EURC. The funded pool is `0x43047A302cD99DDb32E32B2886B40935b60aD2C1` at 0.05%; we checked it by RPC on 6 Dec 2026.
- **What we expected:** one page listing testnet deployments with the funded stablecoin pools.
- **Suggestion:** for each testnet, list the pools that have liquidity next to the deployment addresses, with their fee tier.

### 2. Thin testnet liquidity

- **What happened:** a 1 USDC quote returned 0.9358 EURC. A 10 USDC quote returned 9.348542 EURC (rate 0.9348542, sold over x402: [settlement tx](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734)). Our 0.05 USDC swap delivered 0.046796 EURC ([tx](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c)). The price moves with size, and nobody arbitrages it toward a real EUR rate, so we keep demo amounts small and say the rate is a testnet rate.
- **What we expected:** a testnet pool deep enough that a quote of a few hundred dollars stays near the real rate.
- **Suggestion:** seed and maintain a reference USDC/EURC pool on Base Sepolia, or document how deep the existing one is.

### 3. SwapRouter02's `exactInputSingle` has no deadline field

- **What happened:** SwapRouter02's `exactInputSingle` takes a 7-field struct without `deadline` (selector `0x04e45aaf`). The original SwapRouter's version takes 8 fields with `deadline`. Most examples online use the 8-field version. The governed account whitelists by selector, so registering the 8-field signature would whitelist a selector SwapRouter02 does not have, and every swap would be refused on chain.
- **What we expected:** the docs to make the two routers' signatures hard to confuse.
- **Suggestion:** put the exact SwapRouter02 signature and selector on the deployments page, and explain the difference from the original SwapRouter.

### 4. The swap needs a separate approve, which smart accounts must whitelist too

- **What happened:** a swap from the governed account is two calls: `USDC.approve(SwapRouter02, amount)`, then `exactInputSingle`. Each must be granted and whitelisted on the account, and each costs a meta-transaction. We approve the exact amount each time, not an unlimited allowance, so the router can never pull more than one swap's worth.
- **What we expected:** a single call for contract accounts.
- **Suggestion:** a short guide for smart or governed accounts covering exact-amount approvals compared with Permit2, and which selectors to whitelist for each.

### 5. Trading API on testnets

- **What happened:** the [supported-chains page](https://developers.uniswap.org/docs/trading/swapping-api/supported-chains) (checked 6 Dec 2026) lists Base Sepolia (84532) with Universal Router 2.1.2 `0x8702463e73f74d0b6765aBceb314Ef07aCb92650`, and notes that only Ethereum Sepolia and Unichain Sepolia appear in the web app; all listed testnets work through the API. We still quote with QuoterV2 and swap with SwapRouter02 for a governance reason: the Trading API returns calldata for Universal Router `execute`, which takes arbitrary command bytes. Our governed account whitelists by (target, selector), so allowing `execute` would let the agent run any route to any recipient. `exactInputSingle` is one fixed selector with an explicit recipient and minimum out, which the whitelist can bound. We did not request a Trading API key, so the API path is not tested.
- **What we expected:** a way to use the Trading API from an account that must restrict what an agent can sign.
- **Suggestion:** a Trading API option that returns SwapRouter02-style single-pool calldata (fixed selector, explicit recipient), or a guide for smart and governed accounts on bounding Universal Router commands (allowed commands, recipients and tokens).

## ENS

The ENS prize does not ask for a FEEDBACK.md; we include this because ENSv2 on Sepolia was new to us and other builders may hit the same things.

How we use it: each Mind gets `<mind>.<owner>.hellopie.eth` on ENSv2 Sepolia with its own resolver. The records hold `class = Agent`, `agent-context`, `agent-endpoint[web|mcp]`, `addr` on Base Sepolia (the governed account), data `accounts[84532]`, data `payment-preference`, and `agent-registration[<ERC-8004 registry>][<id>]`. The Mind's own key holds only `SET_TEXT` on its resolver. Code: [`apps/be/src/ens.ts`](apps/be/src/ens.ts), [`apps/be/scripts/ens-demo.ts`](apps/be/scripts/ens-demo.ts).

### 1. ENSv2 on Sepolia: one registry per level, one resolver per Mind, DNS-encoded names

- **What happened:** every level of a name needs its own subname registry: `hellopie.eth`, then `<owner>.hellopie.eth` (deployed per user through the VerifiableFactory), then the Mind's label. Enhanced Access Control is scoped per resolver, so giving a Mind's key rights over its own records and nothing else means one resolver per Mind. Resolver setters take the DNS-encoded name (`bytes`), not a namehash, so we encode with `packetToBytes` from `viem/ens`.
- **What we expected:** subnames under one registry, as in ENSv1, and setters keyed by namehash.
- **Suggestion:** an end-to-end "agent fleet under your name" guide for ENSv2: registry per level, resolver per agent for EAC, and DNS encoding, with the role bitmaps (`SET_TEXT = 1 << 4`, and so on) in one table.

### 2. Data records and text records

- **What happened:** ENSIP-28 `accounts[<chainId>]` and ENSIP-31 `payment-preference` are data records (`setData(bytes name, string key, bytes value)`), not text records, so they need `setData` and are read with the data resolver function, not `text()`. `payment-preference` is a concatenation of ERC-7930 interoperable addresses (USDC and EURC on 84532 for us). We write `accounts[84532]` without the consent proof ENSIP-28 describes, so readers should treat it as unverified.
- **What we expected:** the draft ENSIPs to say plainly which records are data records, with an encoded example.
- **Suggestion:** a table in the docs that lists, for each agent record, text or data and an encoded example value, plus a helper for ERC-7930 encoding and the ENSIP-28 consent signature.

### 3. viem does not decode EAC errors

- **What happened:** when the Mind's key calls `setText` on its parent's resolver, the simulation reverts as expected, but viem reports only "reverted" without the error name. `EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)` is not in any ABI viem ships for ENS, so we added it to our own resolver ABI.
- **What we expected:** the ENSv2 resolver ABI, errors included, to be published as a package that viem or the ENS libraries use.
- **Suggestion:** publish the ENSv2 ABIs (registries, resolver, errors) in a package and add the errors to viem's ENS actions.

### 4. Basenames testnet: resolves on Base Sepolia, fails from L1 Sepolia

- **What happened:** we registered `hellopie.basetest.eth` on Base Sepolia ([tx](https://sepolia.basescan.org/tx/0x54e26f4c1c3521c6665b241285c592a3b4ac183ed79d77108d741a67f2607a4e)), and it resolves through the Base Sepolia registry and L2 resolver. From Ethereum Sepolia, the Universal Resolver returns null records. The Basenames L1Resolver's CCIP-Read gateway, `api-entry-gateway-development.cbhq.net`, does not resolve in DNS (no answer from 1.1.1.1 or 8.8.8.8, 6 Dec 2026).
- **What we expected:** a testnet Basename to resolve from L1 Sepolia the way a mainnet Basename resolves from L1.
- **Suggestion (for Base and ENS):** fix or replace the testnet gateway host, and list the expected gateway in the Basenames README so builders can tell a gateway outage from a mistake on their side.
