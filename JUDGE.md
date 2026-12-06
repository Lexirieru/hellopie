# HelloPie: guide for judges

What HelloPie does, what has run on chain, and how to check it yourself in about ten minutes. The full picture, with code paths, is in [README.md](README.md). Every transaction is listed in [docs/proofs.md](docs/proofs.md).

- Live demo: https://hellopie-fe.vercel.app
- Demo video: `TODO(Axel): demo video URL`
- Landing: https://hellopie-landing.vercel.app · Trust Center: https://hellopie-trust.vercel.app · Status: https://hellopie-status.vercel.app · Docs: https://hellopie-docs.vercel.app (sources in [apps/docs](apps/docs))

> A hackathon prototype for ETHGlobal Agentic Markets (Bloxchain, ENS and Uniswap prizes). Money runs on **Base Sepolia**, names on **Ethereum Sepolia**. Nothing moves real money.

## HelloPie in one minute

An AI assistant that can pay is one prompt injection away from paying the wrong person. HelloPie keeps the limits outside the model:

1. **The account decides what the Mind may call.** Each Mind acts from its owner's **Bloxchain governed account** through the role `HELLOPIE_MIND`. That role may call only USDC and EURC (`transfer`, `approve`), Uniswap SwapRouter02 (`exactInputSingle`) and HelloPie Credits (`deposit`). Anything else reverts on chain (`TargetNotWhitelisted` / `NoPermission`), even if the owner approved it in the app.
2. **Several actors share authority.** The owner's EOA owns the account and signs every configuration change. HelloPie's relayer only broadcasts and pays gas. The Mind's key can only sign whitelisted calls. A recovery address the owner picks is the fourth actor.
3. **Big payments wait.** A transfer over the review threshold becomes a time-locked request on the account. The owner approves or cancels it with a signature.
4. **Amount caps are a backend check, and we say so.** Bloxchain has no on-chain amount limits, so HelloPie's backend enforces the daily cap before it broadcasts. The Wallet screen labels which limit is on chain and which is not.
5. **EUR payouts on Uniswap.** To pay a European supplier, the Mind quotes USDC→EURC on the Uniswap v3 0.05% pool (QuoterV2) and swaps through SwapRouter02 from the governed account. Other agents can buy the same quote over x402.
6. **A name other agents can resolve.** Each Mind gets `<mind>.<owner>.hellopie.eth` on ENSv2 Sepolia with its own resolver. The records point to its governed account on Base Sepolia, its payment preference (USDC, EURC), its endpoint and its ERC-8004 agent id. The Mind's key may edit only its own text records.
7. **Verifiable AI.** Every reply runs on a NEAR AI Cloud private TEE model, and its signature is checked against the hardware attestation before the app shows "Verified".

## Check it on chain (no setup)

| Claim | Transaction |
|---|---|
| Account minted from the official BasicFactory | [0x2de3e4ca…](https://sepolia.basescan.org/tx/0x2de3e4cabbeb733ccd20c8354e343ca90134e261430e5ea831ca4083884a3b5d) |
| Owner-signed guard batch (functions + whitelist), broadcast by the relayer | [0xcfd331c6…](https://sepolia.basescan.org/tx/0xcfd331c6fd5f98c9abfa13c1d3f1313cb94c46131156fd101e0477694f8d7786) |
| Owner-signed role batch (`HELLOPIE_MIND` + grants) | [0x1c0d00eb…](https://sepolia.basescan.org/tx/0x1c0d00eb00057946c25a4e83c699e202d93d10d7713d82b3d9b1fa9823cf9a38) |
| **Allowed:** the Mind pays 0.01 USDC through its role | [0x09b8b186…](https://sepolia.basescan.org/tx/0x09b8b186bcdec40bff2e60724f70378b8b5d45fb7e187e67ef2f7de582742d16) |
| **Rejected:** the Mind tries a WETH transfer, reverted with `TargetNotWhitelisted` | [0x42ee770b…](https://sepolia.basescan.org/tx/0x42ee770bc9669e6965a7922e103df7f68594ff2cc913025f007bc1cf41511b1a) |
| Uniswap swap USDC→EURC from the governed account, paid to the supplier | [0xa831c24d…](https://sepolia.basescan.org/tx/0xa831c24da6540f86bf04e76225a6873f50456a10997509ec082acbcb75b9e32c) |
| Review opened, then approved by the owner's signature | [0xfa8a5a46…](https://sepolia.basescan.org/tx/0xfa8a5a46238a416d91e80bc5e94ab88c498791208fbaa92e457a6282fc4d9409), [0x35d07f01…](https://sepolia.basescan.org/tx/0x35d07f0194571da7263881e832e80a2ba540ea115a4a7bb57cbe133a610144c2) |
| Review canceled by the owner, nothing moved | [0x18791ef3…](https://sepolia.basescan.org/tx/0x18791ef3cb818dc1c336dfefc46b28b28635ff26ea300c86c2a0897d68f15a24) |
| x402 sale of a Uniswap quote, settled by the facilitator | [0x09540fca…](https://sepolia.basescan.org/tx/0x09540fca675b1b9cad3693c37379977d2a05b4bdc7da1f079bcadfdcbbf5b734) |
| ENS: the Mind's own resolver and subname `treasury.axel.hellopie.eth` | [0xbc249b08…](https://sepolia.etherscan.io/tx/0xbc249b0827c68783665b396dc8de4ec8777816a968e33e4b029bda493221dd5a), [0x9da176ce…](https://sepolia.etherscan.io/tx/0x9da176ce41c7d22f08b629e6d4d92cc34ad69afb8a1af836784c9ebc7f10fdb7) |
| ENS: the Mind's key edits its own record (Enhanced Access Control) | [0x26c9cdf6…](https://sepolia.etherscan.io/tx/0x26c9cdf6540963edeb7d78f60a48eded53797877c8bf8487dd5dd330c74c8491) |

Resolve the name yourself: open `treasury.axel.hellopie.eth` in the [ENS app (Sepolia)](https://sepolia.app.ens.domains/treasury.axel.hellopie.eth), or with viem against the Sepolia Universal Resolver. The Base Sepolia address is `0xd5246F6910e61a98eC13aeE69a04bC7472E7530c`, the governed account from the proof run.

## Try it on the hosted app

https://hellopie-fe.vercel.app

The API behind it runs on a VPS over plain HTTP for now; the web app reaches it through Vercel's proxy, so the browser only talks HTTPS. HTTPS on the API and a custom domain come later.

You need a browser wallet (MetaMask, Rabby, Coinbase Wallet) on Base Sepolia with a little ETH for the mint and some USDC from the [Coinbase faucet](https://portal.cdp.coinbase.com/products/faucet).

1. **Sign in.** Click **Connect wallet** and sign the Sign-In with Ethereum message. No password, no email.
2. **Make a Mind.** Choose **Payments Mind** and give it a name. Ask *"How do you pay a supplier in euros?"* The reply carries the **Verified** badge; click it to see the TEE proof. Your first 5 prompts are free.
3. **Give it a governed account.** Open **Wallet** and follow **Setup steps**:
   - **Create account**: your wallet mints a BasicAccount from Bloxchain's BasicFactory. You are the owner; enter a recovery address you control. HelloPie's relayer is set as broadcaster.
   - **Allow the Mind**: sign the guard batch (registers `approve`, `exactInputSingle`, `deposit`; whitelists USDC, EURC, SwapRouter02, Credits).
   - **Give it its role**: sign the role batch (creates `HELLOPIE_MIND` with the Mind's key).
   You should see: **It may only call** listing those four contracts, and **Most it may spend per day**, labeled as HelloPie's check.
4. **Fund it.** Send 1 USDC from your wallet to the account address shown in Wallet.
5. **Name it.** Under **ENS name**, enter your name and the Mind's name, then click **Create ENS name**. You should see `<mind>.<you>.hellopie.eth` with a link to the ENS app.
6. **Pay a supplier in EUR.** In the chat: *"Pay 0.05 EUR to 0x… for invoice 12."* You should see an approval card with the Uniswap quote. Click **Approve**, then see the swap under **Recent activity** with **View on Explorer**.
7. **Hit a limit.** Ask for a payment above the daily cap. You should see it refused before anything is sent, and listed as blocked.
8. **Review before settle.** Ask for a transfer above the review threshold (default 5 USDC, or lower it under **Change limits**). It becomes a time-locked request: approve or cancel it in Wallet with one signature.
9. **Rejected on chain.** The app only builds whitelisted calls, so it cannot be made to send a forbidden one; the proof above shows what the account does when one arrives.

## Run it locally

Needs Node 24.22.1 or later, Bun, Docker, Foundry and a NEAR AI Cloud API key. For the money flow, also a funded Base Sepolia relayer key. Commands and the same "do X, see Y" steps are in [README: Local](README.md#local). The proof scripts (`apps/be/scripts/bloxchain-demo.ts`, `ens-demo.ts`) reproduce the transactions above with your own keys.

Tests that need no API key or chain: `forge test` in `sc/`, `bun run test:unit` in `engine/`, `bun run test` in `apps/be/` (local Postgres, fake engine and fake wallet) and in `apps/fe/`.

## Good to know

- Testnet only: Base Sepolia (money) and Ethereum Sepolia (ENS). LI.FI bridge routes are quotes only.
- The Uniswap USDC/EURC pool on Base Sepolia is thin, so the EUR rate is a testnet rate (10 USDC quoted 9.3485 EURC on 6 Dec).
- The model runs on the team's NEAR AI Cloud credit during the hackathon, so usage is rate limited; over a limit the API answers `429`.
- What we hit with each partner's stack, with suggestions: [FEEDBACK.md](FEEDBACK.md).
