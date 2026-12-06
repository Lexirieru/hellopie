# deploy

> **This build (Base):** public on `hellopie.xyz` since 6 Dec 2026: the landing (`hellopie.xyz`, `www.`), the web app (`app.`), docs, status and Trust Center (`docs.`, `status.`, `trust.`) on Vercel, and the API (`api.hellopie.xyz`) on Axel's VPS in Docker with nginx and Let's Encrypt ("Docker on a shared VPS" below, `vercel.md`). The Proxmox box and Cloudflare Tunnel procedure that follows is the earlier setup, kept as reference; those `hellopie.xyz` names no longer point at that box. What differs on a plain VPS is in "Plain VPS (this build)" below; the Docker setup prepared for Axel's own VPS is in "Docker on a shared VPS" and the Vercel steps in `vercel.md`.

Hosted demo (#22): the engine, the backend, the web app and the landing page run natively (no Docker) in one Debian 13 LXC on a Proxmox node, with Postgres 17 + pgvector in the same container. Public HTTPS comes from a Cloudflare Tunnel that runs elsewhere and points at the container's LAN address; nothing in the container listens publicly.

| Service | Port (container only) | Unit |
|---|---|---|
| engine | 4100 | `hellopie-engine.service` |
| backend | 4000 | `hellopie-be.service` (applies migrations at start) |
| web app (`apps/fe`, `next start`) | 3000 | `hellopie-fe.service` (#125); public at `https://app.hellopie.xyz` |
| landing page (`apps/landing`, `next start`) | 3100 | `hellopie-landing.service` (#266); public at `https://hellopie.xyz` once the apex points at it (step 8) |
| Postgres 17 + pgvector 0.8 | 5432 (loopback) | `postgresql` |

## One-time container setup (done 5 Nov for the team's container)

1. Debian 13 LXC, unprivileged, 2 cores, 2 GB RAM, 16 GB disk, no nesting (no Docker needed).
2. `apt-get install curl ca-certificates git unzip xz-utils postgresql postgresql-17-pgvector`.
3. Node **24.22.1** in `/opt/node` (symlinks in `/usr/local/bin`) and Bun **1.3.9** in `/usr/local/bin`, the versions the repo pins.
4. User `hellopie`; role and database `hellopie` with `create extension vector`.
5. Proxmox firewall on the container (`firewall=1` on `net0`, `policy_in: DROP`): in only the backend port 4000, the web app port 3000 and the landing port 3100 (#266) from the tunnel host, SSH from the LAN, and ICMP. The engine (4100) listens on all interfaces, so the firewall is what keeps it private; Postgres listens on loopback only. Checked 5 Nov: 4100 blocked from the LAN, reachable inside the container.
   **Keep `cloudflared` off this container.** The backend's `/internal/*` routes answer only on loopback (#52); that is safe only while the tunnel connects from another host. Run inside the container, tunnel requests would come from 127.0.0.1 and pass that check (the engine key would be the only one left).
6. IPv6 off in the container (`/etc/sysctl.d/90-hellopie-no-ipv6.conf`: `net.ipv6.conf.all.disable_ipv6 = 1`, same for `default`). The LAN hands out an IPv6 route that does not reach the internet, and `bun install` waits on IPv6 without falling back (the first deploy hung on it, 5 Nov).
7. `/etc/hellopie/` (root, `700`) holds `db.env`, `engine.env`, `be.env` (`600`), with the names from `engine/.env.example` and `apps/be/.env.example`. Keys are generated in the container and never leave it; `ENGINE_API_KEY` is the same in both files. `be.env` sets `COOKIE_SECURE=true` (HTTPS through the tunnel), `AUTH_RECIPIENT` explicitly (the FE must sign for the same value) and `FE_ORIGIN` to the FE's public origin first; more origins can follow, comma-separated (e.g. `http://localhost:3000` for local FE work against this API).
8. Public names (#125): `app.hellopie.xyz` (web app, port 3000) and `api.hellopie.xyz` (backend, port 4000), each an ingress rule on the tunnel host plus a proxied CNAME to the tunnel in the `hellopie.xyz` Cloudflare zone. The apex `hellopie.xyz` serves the landing page (`apps/landing`, port 3100) since 12 Nov: its ingress rule points at 3100 and the firewall lets the tunnel host in on 3100 (#266). The web app no longer redirects the apex (#272). Rollback: point the apex rule back at 3000 and restart `cloudflared`; the web app then answers it directly, without a redirect. No `www`. The first names (`hellopie.jameshub.fun`, `api-hellopie.jameshub.fun`) still route to the same ports; the web app redirects `hellopie.jameshub.fun` to `https://app.hellopie.xyz` (`apps/fe/next.config.js`), because its build calls `api.hellopie.xyz` and the session cookie only reaches the API from the same site. `be.env` lists `https://app.hellopie.xyz` first in `FE_ORIGIN` (sign-in and the Composio return go there). Nothing in `/etc/hellopie/` is needed for it: its only setting, `NEXT_PUBLIC_API_URL`, is public and is built in.

## Plain VPS (this build)

Prepared on 1 Dec, live since 4 Dec (API only, `d994f12`): Ubuntu 24.04 (KVM, 2 vCPU, 4 GB RAM, 60 GB disk, no swap), behind the provider's NAT. Only an SSH port is forwarded to it, so HTTPS goes through a Cloudflare Tunnel, not Caddy; the tunnel's port (TCP 7844) is open outbound. James has the address. Installed: Postgres 17 + pgvector 0.8 from the PostgreSQL apt repository (Ubuntu ships 16), loopback only; Node 24.22.1 and Bun 1.3.9, checksums verified; user, role and database `hellopie`; `ufw` lets in SSH only (IPv4 and IPv6). After a reboot the firewall and Postgres came back by themselves.

The API is public at `https://api-hellopie.jameshub.fun` (a named tunnel, below). The web app and landing page are not on this server (Vercel, below).

Steps 3, 4 and 7 above apply, except `AUTH_RECIPIENT`, which this build does not read. Other differences:

- **Firewall before the first start.** The backend, engine, web app and landing page listen on every interface (4000, 4100, 3000, 3100). Drop all incoming traffic except SSH and, with Caddy, 80/443, on IPv4 **and** IPv6. Check from another machine that 3000, 3100, 4000, 4100 and 5432 are closed.
- **SSH keys only** (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`) and automatic security updates. Both are on since 4 Dec. The provider's image turns passwords on in `/etc/ssh/sshd_config.d/00-vpsmurah.conf`; sshd keeps the first value it reads, so `00-hellopie-keys-only.conf` turns them off by sorting first. Check with `sshd -T | grep -i passwordauthentication`, and from another machine that a password login gets `Permission denied (publickey)`.
- **Write only the env values you set.** An empty `AUTH_DOMAIN=` or `COMPOSIO_URL=` copied from `.env.example` replaces the default with an empty string and breaks sign-in or Composio.
- **Keys from people** are typed on the box with `hellopie-set-key NAME` (`/usr/local/sbin`, hidden input): it saves the value to the env files that use it. Restart the engine and the backend afterwards if they are running.
- **If the web app calls the API directly** (`NEXT_PUBLIC_API_URL` set, not the Vercel setup above), **both names must be on the same site** (e.g. `app.example.com` and `api.example.com`): the session cookie is `SameSite=Lax`.
- **`cloudflared` on the same server:** requests proxied to `127.0.0.1` pass the backend's `/internal/*` loopback check (step 5). Start from `deploy/cloudflared.example.yml` and keep both of its layers: it refuses every API path that contains "internal", and it points at the server's own address, never loopback. A rule on `^/internal` alone is not enough: the backend normalises paths, so `/x/../internal/…` and `//x/internal/…` pass that rule and still reach `/internal/…`. Checked 1 Dec without a live tunnel: `cloudflared tunnel ingress rule` sends every variant tried to 404, and the real backend answers these two and the plain path with `404` on the server's address (`401` from the engine-key check on loopback). Checked again 4 Dec with the tunnel and the backend live: `404` from the internet for the plain path, `/x/../internal/…`, `//x/internal/…`, `/x/%2e%2e/internal/…` and `/Internal/…`, and `404` on the server's address. After any change to the tunnel or the proxy, check all three: `curl -s -o /dev/null --path-as-is -w '%{http_code}' https://<api>/internal/v1/wallet/balance`, and the same with `/x/../internal/…` and `//x/internal/…`. Each must print `404`. These checks cover the two layers together, so also check the second one on the server: `curl` the same paths on `http://<server-ip>:4000`. On any `401`, take the API offline until it is fixed. Any other proxy needs both layers too.
- **Web app and landing on Vercel for now** (Axel, 1 Dec). The server runs only the engine, the backend and Postgres: deploy with `DEPLOY_API_ONLY=1`. On Vercel:
  - `apps/fe`: set `HELLOPIE_API_URL=https://<api>` and leave `NEXT_PUBLIC_API_URL` unset, so the browser calls `/api/v1` on the app's own origin and Vercel forwards it. The session cookie is then first-party, so the app and the API do not need to share a site. It is read at build time: redeploy when it changes.
  - `apps/landing`: set `NEXT_PUBLIC_APP_URL=<web app URL>`.
  - `be.env`: `FE_ORIGIN=<web app URL>` first, `COOKIE_SECURE=true`, `TELEGRAM_WEBHOOK_BASE=https://<api>`.
  - `FE_PROXY_SECRET`: one random value (`openssl rand -hex 32`) in both `be.env` and Vercel's `apps/fe` env (server-only, no `NEXT_PUBLIC_`). The web app's `proxy.ts` then sends each visitor's IP, so per-IP limits (60 sign-in challenges per hour, runs) count each visitor instead of Vercel's address.
  - In `cloudflared.example.yml`, leave out the `<app-host>` and `<landing-host>` rules.
  - Not tested yet: a long chat stream through Vercel's proxy (through the tunnel alone it streams, below). Without `FE_PROXY_SECRET`, per-IP limits count every visitor as one (the proxy's address). `be.env` has it since 5 Dec; Vercel needs the same value, passed one to one.
- **Use a named tunnel, not a quick tunnel (`trycloudflare.com`).** Cloudflare's docs say quick tunnels do not support Server-Sent Events, which the chat uses. A named tunnel also keeps its address, which the Vercel build and the Telegram webhooks depend on.
- **The tunnel on this server** (4 Dec): tunnel `hellopie`, name `api-hellopie.jameshub.fun` (a CNAME in James's `jameshub.fun` zone). It runs as `cloudflared-hellopie.service` under its own user `cloudflared`, with `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome` and `PrivateTmp`. Its config and credentials are in `/etc/cloudflared-hellopie/` (credentials `640 root:cloudflared`); the config is `cloudflared.example.yml` without the app and landing rules. The credentials exist only on this server. Logs: `journalctl -u cloudflared-hellopie`.
- **`be.env` must set `CHAIN=base-sepolia` or `CHAIN=base`** (unquoted): `deploy.sh` refuses any other box.
- **Keys are new for this server.** Never copy an env file or a key from another entry's box.
- **Credits are charged on chain in batches.** One reply costs well under a cent, so the backend sends `Credits.charge` once an account's pending charges reach $0.05 or the oldest is 60 minutes old (`SETTLE_MIN_CREDITS`, `SETTLE_MAX_AGE_MINUTES`). After a test reply, wait up to an hour for the transaction. Pending: `sudo -u postgres psql hellopie -c "select status, count(*) from credit_charges group by 1"`; sent: `select status, tx_hash from credit_settlements order by created_at desc limit 5`.

### Checked on this server (4–5 Dec, previous build with the earlier Credits deployment, a throwaway test wallet)

These results predate the switch to Bloxchain, ENS and Uniswap and the Credits redeploy; they have not been rerun on the current setup.

| What | Result |
|---|---|
| `/v1/health` through the tunnel | `ok`, engine up, revision `d994f12` |
| Sign-in with Ethereum (script, not the web app) | 200 |
| Chat; a long reply through the tunnel | streams; 988 words in 446 chunks, first byte after 2 s, 29 s in all |
| Free prompts, then no credits | 5 free replies, the 6th gets `402 insufficient_credits` |
| Top-up 1 USDC (`approve` + `Credits.deposit` from a script, so no attribution tag) | recorded, balance $1 |
| One paid reply charged on chain | `charge` of 635 micro-USD from the new biller after 60 min, carries the attribution tag |
| Mind email (AgentMail) | the Mind got an inbox; it sent mail after the owner approved and found it in its inbox |
| Telegram | a bot linked to the owner's chat, replied, and its Approve button sent an email |
| Composio (Gmail) | connected a test Google account, the Mind listed the inbox, disconnect left no account at Composio |

Not tested yet: everything through the web app (sign-in, the Top up button and its attribution tag, chat through Vercel's proxy). Approval links in Telegram point at `localhost:3000` until `FE_ORIGIN` is set.

## Docker on a shared VPS (`deploy/vps/`, live since 6 Dec)

### Live (6 Dec)

| What | URL |
|---|---|
| What | URL (since 6 Dec, `hellopie.xyz`) | Fallback |
|---|---|---|
| Web app (`apps/fe`, Vercel project `hellopie-fe`) | https://app.hellopie.xyz | https://hellopie-fe.vercel.app |
| Landing (`apps/landing`, `hellopie-landing`) | https://hellopie.xyz, https://www.hellopie.xyz | https://hellopie-landing.vercel.app |
| Docs (`apps/docs` static export, `hellopie-docs`) | https://docs.hellopie.xyz | https://hellopie-docs.vercel.app |
| Status page (`apps/status`, `hellopie-status`) | https://status.hellopie.xyz | https://hellopie-status.vercel.app |
| Trust Center (`apps/trust`, `hellopie-trust`) | https://trust.hellopie.xyz | https://hellopie-trust.vercel.app |
| API (VPS, nginx site `hellopie-api` -> `127.0.0.1:4400`) | https://api.hellopie.xyz (Let's Encrypt) | http://api-hellopie.43-159-63-76.sslip.io (plain HTTP) |

The web app calls the API through its Vercel rewrite (`HELLOPIE_API_URL=https://api.hellopie.xyz`). `.env.be` has
`FE_ORIGIN=https://app.hellopie.xyz,https://hellopie-fe.vercel.app,http://localhost:3000`. Deployed from the working tree
(`DEPLOY_FROM_WORKTREE=1`, revision `4899220-worktree`).

Checked 6 Dec after the deploy: `/v1/health` ok with the engine up; `/internal/*` (plain, `/x/../`, `//x/`) `404` from
the host and from the internet; through the web app's proxy `GET /api/v1/chain` returns `base-sepolia`, a SIWE login
with a fresh key gets `200` (`/v1/me` `200` with the session, `401` without), and one chat run streamed
(`run.started` ... 6 `text.delta` ... `run.finished`, `run.verified` with `status: verified`, first byte 2.9 s,
6.4 s in all); landing, status (showing "All systems operational" from the API) and Trust Center answer `200`.
Memory after the deploy: Postgres ~44 MiB, backend ~112 MiB, engine ~268 MiB, `hellopie-net` <1 MiB; ~510 MiB
available on the server.

Axel approved moving this build's API to his own VPS in Docker, with the web apps on Vercel
(`deploy/vercel.md`). Every further deploy needs his approval when it runs.

**The server is shared.** It already runs other production services (containers, Node processes, nginx sites). Never
stop, restart, reconfigure or prune anything that is not the `hellopie` compose project: no `docker system prune`, no
`docker image prune -a`, no edits to other nginx sites. Adding one nginx site and `systemctl reload nginx` (graceful)
is the only shared change, and only after `nginx -t` passes.

Checked 6 Dec (read-only, apart from the journal and build-cache cleanup noted): Ubuntu 24.04, x86_64, 2 vCPU, 1.9 GiB
RAM (~0.7 GiB available, the 1.9 GiB swap image full, an 8 GiB swap file empty), 40 GB disk. Docker 29 (containerd
image store, userland proxy on), Compose v5.5.1, buildx 0.37. nginx 1.24 on 80/443 (sites in `sites-enabled`,
`conf.d` empty), certbot 2.9 with its renewal timer, `ufw` allowing only 22, 80, 443. No Node or Bun on the host (the
images bring their own). Port 4400 free on loopback; 55432 is taken on this server by another project (irrelevant
here: our Postgres publishes no port). Disk was 92% full; `journalctl --vacuum-size=200M` (3.0 GB) and
`docker builder prune -f` (dangling cache, 255 MB) brought it to 83% (6.6 GB free). journald has no size cap
(default: 10% of the disk), so the journal grows back to ~4 GB; capping it is the owner's call.

| Container | Image | Memory limit | Port |
|---|---|---|---|
| `hellopie-postgres` | `pgvector/pgvector:pg17` (same major as local dev) | 256 MB (`shared_buffers=32MB`) | none |
| `hellopie-net` | `node:24.22.1-slim`, `sleep infinity` | 16 MB | `127.0.0.1:4400` -> backend 4000 |
| `hellopie-be` | built from `deploy/vps/be.Dockerfile` | 300 MB (heap 192 MB) | via `hellopie-net` |
| `hellopie-engine` | built from `deploy/vps/engine.Dockerfile` | 512 MB (heap 352 MB) | none (4100 inside the pod) |

Measured 6 Dec in a local run of these images (dummy keys): idle after start, Postgres ~67 MiB, backend ~136 MiB,
engine ~275 MiB (peak RSS ~393 MiB while it loads), so ~480 MiB for the stack against ~0.7 GiB available on the
server. Image sizes: engine ~790 MB, backend ~490 MB (sharing the ~230 MB Node base), Postgres ~640 MB; with build
cache, plan ~3 GB of disk for the first deploy. `deploy.sh` refuses to build with less than 3 GB free.

**Loopback.** The backend's `/internal/*` routes answer only to 127.0.0.0/8 or `::1` (`isLoopback`,
`apps/be/src/http.ts`), and the engine must reach them. The engine and the backend therefore share one network
namespace, owned by `hellopie-net` (the Kubernetes pod pattern): engine -> backend is `127.0.0.1:4000`, backend ->
engine is `127.0.0.1:4100` (`ENGINE_URL` and `BACKEND_URL` are fixed in `docker-compose.yml`). `hellopie-net` only
sleeps, so a crash of either service does not take the other's network away. Requests from the host (nginx, a tunnel,
`curl 127.0.0.1:4400`) come through Docker's port mapping from the bridge gateway, not 127.0.0.1. Checked 6 Dec on the
local run: from the host, `/internal/v1/wallet/balance`, `/x/../internal/…` and `//x/internal/…` answer `404`; from
inside the engine container the same route answers `401` (loopback passed, engine key missing), as intended. `deploy.sh`
repeats the host check after every start and stops the backend on anything but `404`.

Files (`deploy/vps/`): `be.Dockerfile`, `engine.Dockerfile` (Node 24.22.1 slim, Bun 1.3.9 only in the install stage,
`node --import tsx src/server.ts`, run as `node`), a `.dockerignore` per Dockerfile, `docker-compose.yml`,
`postgres-init.sql` (`create extension vector` on first start), `env.db.example`, `env.be.example`,
`env.engine.example` (names only), `deploy.sh`, `nginx-hellopie-api-acme.conf` and `nginx-hellopie-api.conf`.

### One-time setup on the server

1. `mkdir -p /home/ubuntu/hellopie && chmod 700 /home/ubuntu/hellopie`, then write `.env.db`, `.env.be` and
   `.env.engine` there (mode 600) from the three examples. Keys are new for this server. Write only the values you set.
   `DATABASE_URL` uses host `hellopie-postgres` and the password from `.env.db`; `ENGINE_API_KEY` is the same in both
   app files; `.env.be` sets `COOKIE_SECURE=true`, `CHAIN=base-sepolia`, `FE_ORIGIN` = the web app's production URL
   (first), `FE_PROXY_SECRET` = the value on Vercel, `TELEGRAM_WEBHOOK_BASE` and `MCP_BASE_URL` = the API's HTTPS origin.
2. HTTPS for the API, so the Vercel web app can reach it (below).

### HTTPS for the API (done: `api.hellopie.xyz`, Let's Encrypt, 6 Dec)

The Vercel web app builds `HELLOPIE_API_URL` in, and the chat streams Server-Sent Events, so the API needs a **stable**
HTTPS name that carries SSE.

- **Recommended: nginx + Let's Encrypt on a wildcard-DNS name.** The server is reachable on 80/443 and already runs
  nginx and certbot. `sslip.io` resolves `api-hellopie.<ip-with-dashes>.sslip.io` to that IP (checked 6 Dec), and
  Let's Encrypt issues for it over HTTP-01. Stable, carries SSE, no account. Downsides: the name shows the IP, and
  sslip.io is a third party (if it fails, the name stops resolving). Steps:
  1. Put the name into both nginx files in place of `api.hellopie.TBD`.
  2. `sudo mkdir -p /var/www/hellopie-acme`; install `nginx-hellopie-api-acme.conf` as
     `/etc/nginx/sites-available/hellopie-api`, link it into `sites-enabled`, `sudo nginx -t && sudo systemctl reload nginx`.
  3. `sudo certbot certonly --webroot -w /var/www/hellopie-acme -d <name>` (renewed by the existing certbot timer).
  4. Replace the site file with `nginx-hellopie-api.conf`, `sudo nginx -t && sudo systemctl reload nginx`.
  5. From another machine: `curl https://<name>/v1/health`, and the three `/internal/` paths from "Plain VPS" above
     must each print `404`.
- **A named Cloudflare Tunnel** in a zone the team controls (as on the previous server) works too; keep both layers
  of `cloudflared.example.yml` and point it at `127.0.0.1:4400` (the loopback check is still safe here, since Docker's
  mapping hides the host's 127.0.0.1 from the backend; `deploy.sh` checks it).
- **Not a quick tunnel (`cloudflared tunnel --url`).** Cloudflare's docs (read 6 Dec): quick tunnels do not support
  Server-Sent Events, allow 200 in-flight requests, and change name on every start, which would force a web app
  rebuild each time. Fine for a one-off `curl`, not for the demo.
- Not self-signed on a spare port: browsers and Vercel's proxy refuse it.

Then on Vercel: `HELLOPIE_API_URL=https://<name>` and `NEXT_PUBLIC_API_URL` unset (`deploy/vercel.md`).

### Deploy

```sh
DEPLOY_HOST=ubuntu@<server> DEPLOY_CHECK_ONLY=1 deploy/vps/deploy.sh   # checks only, changes nothing
DEPLOY_HOST=ubuntu@<server> deploy/vps/deploy.sh
```

It ships `git archive HEAD` of `engine/`, `apps/be/`, `chains/`, `sc/deployments/` and `deploy/vps/` plus `REVISION`
to `/home/ubuntu/hellopie/src` (rsync `--delete`), builds the backend image then the engine image on the server (the
old ones are kept as `:prev`), runs `docker compose -p hellopie up -d`, waits for `/v1/health` on `127.0.0.1:4400`
(ok, engine up, the new revision), reads `/v1/status`, and checks `/internal/*` gives `404` from the host. It refuses
uncommitted changes in those folders (`DEPLOY_ALLOW_DIRTY=1` ships HEAD anyway; `DEPLOY_FROM_WORKTREE=1` ships the
working tree with `.env*`, `node_modules`, tests and `.git` left out). Before anything changes it stops (exit 3) when an
env file is missing, not mode 600 or lacks a required name (values are never printed), `CHAIN` is not `base-sepolia`
or `base`, less than 3 GB is free, port 4400 belongs to something else, or a migration added since the server's
`REVISION` is destructive (`destructive-sql.sh`) or one that already ran changed. Exit 4: unhealthy, `:prev` images put
back; 5: the rollback is unhealthy too; 6: `/internal/*` answered something other than `404` from the host, backend
stopped. Afterwards it removes only this project's dangling images.

If the server ever has too little disk to build: `docker buildx build --platform linux/amd64` both images locally
(context: the same export), then `docker save hellopie-be:latest hellopie-engine:latest | gzip | ssh <server> 'gunzip | docker load'`
and `docker compose -p hellopie up -d --no-build`.

Logs: `docker logs -f hellopie-be` / `hellopie-engine` (rotated, 3 x 10 MB each). Memory: `docker stats --no-stream`.
Database: `docker exec -it hellopie-postgres psql -U hellopie hellopie`.

## Deploy

```sh
# Engine and backend only (web app and landing hosted elsewhere, e.g. Vercel)
DEPLOY_API_ONLY=1 DEPLOY_HOST=root@<server> deploy/deploy.sh
# Plain VPS, everything
DEPLOY_HOST=root@<server> DEPLOY_FE_API_URL=https://<api> DEPLOY_APP_URL=https://<app> deploy/deploy.sh
# Proxmox LXC
DEPLOY_HOST=root@<proxmox-node> DEPLOY_CT=<vmid> DEPLOY_FE_API_URL=https://<api> DEPLOY_APP_URL=https://<app> deploy/deploy.sh
```

With `DEPLOY_API_ONLY=1` nothing is built, the two URLs are not needed, only `engine/`, `apps/be/`, `deploy/`, `chains/` and `sc/deployments/` are shipped, and the web app and landing units are stopped and disabled if they were on. The other checks and the rollback are the same; if a rollback restores a release that has the web app and landing, it starts them again but does not enable them at boot.

For another SSH port use `DEPLOY_HOST=ssh://root@<server>:<port>`. `DEPLOY_APP_URL` becomes the landing page's `NEXT_PUBLIC_APP_URL` (e.g. `https://app.hellopie.xyz`).

Without `DEPLOY_CT` every command runs over SSH on `DEPLOY_HOST` itself; with it, through `pct exec` in that LXC.

Run it from an up-to-date `main`: it refuses any other `HEAD` unless `DEPLOY_ALLOW_BRANCH=1`. It builds the web app on the machine that runs it (`next build` from `git archive HEAD` of `apps/fe/`, with `NEXT_PUBLIC_API_URL` = `DEPLOY_FE_API_URL`, required; it needs ~1.5 GB, more than the box can spare, so the box never builds; a failed build changes nothing), and the landing page the same way (`apps/landing/`, with `NEXT_PUBLIC_APP_URL` = `DEPLOY_APP_URL`, required, and `NEXT_PUBLIC_DEMO_VIDEO_URL` = `DEPLOY_LANDING_VIDEO_URL`, optional: without it the demo section shows its placeholder, since the video is not in git). Then it ships `git archive HEAD` of `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/` and `deploy/` plus the built `.next` of both (without the cache) (never the working tree, so no local `.env`), runs `bun install --frozen-lockfile` (`--production` for `apps/fe` and `apps/landing`), swaps `/opt/hellopie/app` (the previous release stays in `/opt/hellopie/release-old`), restarts the four units and waits for both `/v1/health` (the backend's must report the new `revision`), the web app's home page and the landing's. Refuses to run with uncommitted changes in those folders.

Before it changes anything it checks the box, and it stops with exit `3` (nothing changed) when:
- `DEPLOY_CT` is empty and `DEPLOY_HOST` is a Proxmox node or cannot be reached;
- `/etc/hellopie/be.env` on the box does not set `CHAIN=base-sepolia` or `CHAIN=base` (other entries use the same paths and ports);
- `/opt/hellopie/app` differs from git at the `REVISION` it runs (sha256 of every file in `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/`, `deploy/`, except `node_modules` and the two `.next`; a folder the box does not have yet is skipped): hand edits, or extra files;
- a new migration in `apps/be/migrations/` contains `drop`, `delete`, `truncate` or `alter … type` (comments ignored), or a migration that already ran was changed or removed (it would never run again).

If the services are not healthy within 2 minutes after the swap, it puts `release-old` back with its own units and exits `4` (the bad release stays in `release-bad`); exit `5` means the rollback is not healthy either.

`DEPLOY_CHECK_ONLY=1` runs only these checks. One-off overrides, each needing Axel's approval for that deploy: `DEPLOY_ALLOW_HAND_EDITS=1`, `DEPLOY_ALLOW_DESTRUCTIVE=1`.

`GET /v1/health` on the backend answers `revision`, so `curl https://api.hellopie.xyz/v1/health` shows what is live.

Manual rollback (needs Axel's approval): `mv /opt/hellopie/app /opt/hellopie/release-bad && mv /opt/hellopie/release-old /opt/hellopie/app && systemctl restart hellopie-engine hellopie-be`.

Logs: `journalctl -u hellopie-engine -u hellopie-be -f`.

## When to deploy (decided 9 Nov, #22)

Axel approves every merge to `main`, and that approval covers deploying that `main` here (root `CLAUDE.md`, rule 3). So after a merge, `main` is deployed without asking again, once the GitHub CI for that commit has passed. Still a separate approval each time: a branch (`DEPLOY_ALLOW_BRANCH=1`), a change to `be.env` or other secrets, a manual rollback.

The deploy must stop by itself, and ask, instead of overwriting or breaking things:
- **Hand edits on the box:** if `/opt/hellopie/app` differs from git at the revision it was deployed from, do not deploy; report it.
- **Destructive migrations:** if a new file in `apps/be/migrations/` contains `drop`, `delete`, `truncate` or `alter … type`, do not deploy; ask Axel. Foreign-key actions (`on delete cascade`, `on update set null`, …) do not count: they delete nothing when the migration runs. The check is `deploy/destructive-sql.sh` (it prints the statements it stopped on); `deploy/test-destructive-sql.sh` runs it on every migration and on known destructive statements.
- **Failed health check:** if either `/v1/health` fails after the swap, roll back to `release-old` automatically and report it.

After each deploy, post one comment on the merged PR: the revision, `/v1/health`, and any rollback. That comment also tells the team the merge is live.

`deploy.sh` makes the three stops above; `deploy/autodeploy/` does the rest.

## Automatic deploy (`deploy/autodeploy/`)

`autodeploy.sh` runs every 2 minutes from a systemd **user** timer on an always-on machine on the LAN (the box has no public SSH). Today that is James's `ct-dev-env`. Each run:
1. fetches `origin/main` into its own clone (`~/.local/share/hellopie-autodeploy/repo`) and reads the box's `REVISION`; if they match, it stops;
2. waits while a GitHub check on that commit is still running; if one failed, it does not deploy and says so on the PR. A merge that changes no CI folder has no checks: it waits 5 minutes after the merge, then goes ahead;
3. runs that commit's `deploy/deploy.sh` and posts one comment on the merged PR (a commit comment for a direct push): the revision, `/v1/health`, and any stop or rollback, mentioning `AUTODEPLOY_NOTIFY` when a person is needed. Only `deploy.sh`'s result lines are posted, never service logs.

One attempt per commit: a stop, a rollback or failed CI is not retried; the next merge is tried as usual. An error before the swap (network, SSH) is retried 3 times. To retry a commit by hand after fixing the cause, delete `~/.local/share/hellopie-autodeploy/state/<sha>`. Run log: `journalctl --user -u hellopie-autodeploy`.

Setup (once, on the LAN machine, as a user with `gh auth login` done and an SSH key for the Proxmox node). Since #125 the machine also builds the web app: it needs Node 24 and Bun 1.3.9 (on `PATH`, or in `/opt/node/bin` and `~/.bun/bin`) and ~1.5 GB of free memory while it builds:

```sh
install -Dm755 deploy/autodeploy/autodeploy.sh ~/.local/bin/hellopie-autodeploy
install -Dm600 deploy/autodeploy/autodeploy.env.example ~/.config/hellopie-autodeploy.env   # then edit
install -Dm644 -t ~/.config/systemd/user deploy/autodeploy/hellopie-autodeploy.{service,timer}
loginctl enable-linger "$USER"
systemctl --user daemon-reload && systemctl --user enable --now hellopie-autodeploy.timer
```

Reinstall `~/.local/bin/hellopie-autodeploy` when `autodeploy.sh` changes (it is a copy, so a checkout never changes a running script). `deploy.sh` itself always comes from the commit being deployed. Stop it: `systemctl --user disable --now hellopie-autodeploy.timer`; then deploy by hand as above.

## Watching the NEAR AI credit and the demo wallet (#43)

- Each finished run logs one line: `journalctl -u hellopie-be | grep 'run usage'` (tokens and cost, no content).
- Totals: `sudo -u postgres psql hellopie -c "select count(*), sum(cost_usd) from runs where started_at > now() - interval '1 day'"`.
- Demo wallet payments: `sudo -u postgres psql hellopie -c "select status, count(*) from wallet_payments group by 1"`.
