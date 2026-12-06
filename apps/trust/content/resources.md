---
title: Resources
description: Documents and commands to check HelloPie's claims yourself, grouped by verification, contracts, API and security.
---

## Verification

- [A verified reply's TEE Explorer report](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2): reads VERIFIED.
- [Verified replies](https://hellopie-docs.vercel.app/verified-replies): badge levels and what the proof holds.
- [How a reply is priced](https://github.com/Lexirieru/hellopie/blob/main/apps/be/src/credits.ts): tokens times NEAR AI's live price per model, plus the markup, rounded up to the micro-USD; one ref per run segment, so a retry never charges twice.

## Contracts

- [Contracts README](https://github.com/Lexirieru/hellopie/blob/main/sc/README.md): what MindRegistry and Credits do, how money moves through Credits, and how they are deployed and verified (deployed and verified on Base Sepolia: [MindRegistry](https://sepolia.basescan.org/address/0x9624b519b7feFa60e64e70918E8AeB7B7d2238aB#code), [Credits](https://sepolia.basescan.org/address/0xF0FC5a7a6801C6eBDBC23793a32B0fF5dd9e89dc#code)).
- [Credits tests](https://github.com/Lexirieru/hellopie/blob/main/sc/test/Credits.t.sol): unit and fuzz tests, including withdrawals while paused and a fuzz test that reserves always cover what the contract owes.
- [Chain config](https://github.com/Lexirieru/hellopie/blob/main/chains/chains.json): every address HelloPie uses per network (stablecoins, Bloxchain, ERC-8004, ENS, Uniswap, x402, LI.FI).

## API

- [OpenAPI spec](https://github.com/Lexirieru/hellopie/blob/main/docs/openapi.json), rendered in the [API reference](https://hellopie-docs.vercel.app/api-reference).
- [API contract](https://github.com/Lexirieru/hellopie/blob/main/docs/api-contract.md): every route, field and event.
- [Streaming events](https://hellopie-docs.vercel.app/events) and [Errors](https://hellopie-docs.vercel.app/errors).
- [Status page](https://hellopie-status.vercel.app) and its data at [GET /v1/status](http://api-hellopie.43-159-63-76.sslip.io/v1/status).

## Security

- [Security](https://hellopie-docs.vercel.app/security): the layers and how to see each one stop an attack.
- [What is private, and what HelloPie keeps](https://hellopie-docs.vercel.app/privacy).
- [Hosted demo setup](https://github.com/Lexirieru/hellopie/blob/main/deploy/README.md): firewall, tunnel, where keys live.
- [Report an issue](https://github.com/Lexirieru/hellopie/issues/new).
