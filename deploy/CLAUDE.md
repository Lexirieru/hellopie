# CLAUDE.md — deploy/

Hosted demo: engine, backend, web app and landing page run natively in one Debian LXC with Postgres + pgvector, behind a Cloudflare Tunnel on another host. Full procedure in `README.md`. Root rules in `/CLAUDE.md` apply; **every deploy needs Axel's approval**.

**Update this file and `README.md` whenever what is shipped, a unit, a port, an env file or a check changes.**

## Docker on a shared VPS (`vps/`) and Vercel (`vercel.md`), live since 6 Dec

Live URLs and the checks run: `README.md`, "Live (6 Dec)". This build's API: Axel's own VPS, in Docker (compose project `hellopie`: `hellopie-postgres`,
`hellopie-net`, `hellopie-be`, `hellopie-engine`), with the web app, landing, status page and Trust Center on Vercel.
Procedure, what was checked on the server and the measured memory: `README.md`, "Docker on a shared VPS". Exact Vercel
commands and env per app: `vercel.md`.

- **The server is shared with other production services.** Touch only the `hellopie` compose project, its files in
  `/home/ubuntu/hellopie/` and one nginx site `hellopie-api`. Never stop or restart other containers or processes,
  never edit other nginx sites, never `docker system prune` / `docker image prune -a`.
- `vps/deploy.sh` ships `git archive HEAD` of `engine/`, `apps/be/`, `chains/`, `sc/deployments/`, `deploy/vps/`
  plus `REVISION`, builds on the server, health-checks `127.0.0.1:4400/v1/health`, rolls back to `:prev` images.
- Env: `/home/ubuntu/hellopie/.env.{db,be,engine}` (mode 600), names in `vps/env.*.example` (named without a leading
  dot so `.gitignore`'s `.env.*` does not hide them). Never baked into an image.
- **Loopback:** the engine and the backend share `hellopie-net`'s network namespace so engine -> backend is
  127.0.0.1 and passes `isLoopback`; host traffic arrives from the Docker bridge gateway and gets `404` on
  `/internal/*`. Keep that layout; `deploy.sh` checks it after every start (exit 6).
- The API is published on `127.0.0.1:4400` only. Public HTTPS: nginx + Let's Encrypt on a stable name, or a named
  Cloudflare Tunnel; never a quick tunnel (no SSE, name changes).
  Today (6 Dec) nginx serves it over plain HTTP at `http://api-hellopie.43-159-63-76.sslip.io` (no certificate yet);
  the Vercel web app reaches it only through its `/api/v1` rewrite. HTTPS and a custom domain come later.
- Changing a Dockerfile, the compose file, a port, an env name or a check: update this file, `README.md` and, for the
  web apps, `vercel.md` in the same change.

## What a release ships

`git archive HEAD` of `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/`, `deploy/`, **`chains/` and `sc/deployments/`** (the backend and engine read the chain config and our contract addresses at start), plus the locally built `.next` of the web app and landing. With `DEPLOY_API_ONLY=1` the web app and landing are left out (built, shipped and started nowhere). Never the working tree, so no `.env`.

## Checks before anything changes

- The right box: not a Proxmox node when `DEPLOY_CT` is empty, and `CHAIN=base-sepolia` or `CHAIN=base` in its `be.env`.
- The box's files must match git at its revision (no hand edits).
- No destructive migration: `destructive-sql.sh` flags `drop`, `delete`, `truncate`, `alter … type`. Write migrations that only add (new tables, new columns with defaults). `bash test-destructive-sql.sh` must pass for every migration in the repo.
- Health after the swap, else automatic rollback (exit 4).

## Env on the box

`/etc/hellopie/{db,engine,be}.env` with the names from each folder's `.env.example`. For Base add to `be.env` and `engine.env`: `CHAIN`, `ATTRIBUTION_TAG`, optional `RPC_URL`; `be.env` also `BILLER_PRIVATE_KEY` (holds `BILLER_ROLE` on Credits), `X402_API_KEY`/`X402_PAY_TO` if the x402 seller is on. Mainnet needs `ATTRIBUTION_TAG` or the backend refuses to start.

## Status

This build's server runs the engine, backend and Postgres since 4 Dec (deployed from the previous build; not redeployed on the Bloxchain/ENS/Uniswap setup yet) (`DEPLOY_API_ONLY=1`; Ubuntu 24.04 VPS behind NAT, see `README.md`, "Plain VPS (this build)", including what was checked there). The API is `https://api-hellopie.jameshub.fun`, through a named Cloudflare Tunnel on the same server (not a quick tunnel: no SSE). The web app and landing go on Vercel; `FE_ORIGIN` waits for the web app's URL. This build gets **its own server and domain names**; the box and the `hellopie.xyz` names in `README.md` belong to the BNB entry until its results are out. `deploy.sh` therefore has no default API origin: `DEPLOY_FE_API_URL` and `DEPLOY_APP_URL` (the landing page's link to the web app) are required unless `DEPLOY_API_ONLY=1`, and every `hellopie.xyz` name is refused; `autodeploy.sh` needs `AUTODEPLOY_HEALTH_URL`. `deploy.sh` and `autodeploy.sh` run over SSH on `DEPLOY_HOST` itself, or through `pct exec` when `DEPLOY_CT` is set. `autodeploy.env.example` names no host on purpose. A VPS needs its own firewall, and any proxy on the same server must keep both layers of `cloudflared.example.yml` (no API path with "internal", and never a loopback origin): `README.md`, "Plain VPS (this build)".
