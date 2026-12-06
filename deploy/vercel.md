# Web apps on Vercel (this build)

The web app, landing page, status page and Trust Center run on Vercel; the API (engine, backend, Postgres) runs on the
VPS (`deploy/vps/`). **Every deploy, project creation and env change needs Axel's approval** (root `CLAUDE.md`,
rule 3). First deployed 6 Dec (URLs and checks: `README.md`, "Live (6 Dec)"). Since 6 Dec each app is public on a `hellopie.xyz`
name (below, "Domains"); its `<project>.vercel.app` production URL keeps working as a fallback.

CLI: `npx vercel@68.6.0` (logged in on Axel's machine; `whoami` checked 6 Dec). Below, `vercel` means that command.

## Before the first deploy

- **Projects:** `hellopie-fe`, `hellopie-landing`, `hellopie-status`, `hellopie-trust` (created 6 Dec), `hellopie-docs` (6 Dec).
- **`vercel link` writes a `.env.local`** (a `VERCEL_OIDC_TOKEN`) into the export. Delete it before `vercel deploy`.
- **Changing a value:** `printf %s "$VAL" | V env update NAME --environment production --yes`. With this CLI
  `env rm` asks for a person's confirmation (`--yes` is not enough), so do not remove and re-add.
- The apps' code is untracked on the first deploy, so the exports were made with `rsync` from the working tree
  (excluding `node_modules`, `.next`, `.env*`, `.vercel`, `*.tsbuildinfo`) instead of `git archive HEAD`.
- **Ship a clean export, not the working tree.** `vercel deploy` uploads the folder it runs in, and `apps/fe` has a local
  `.env.local`. Whether the CLI leaves `.env*` files out by default is not proven, so deploy from `git archive HEAD`
  (as `deploy/deploy.sh` does for the box). Env values go to Vercel with `vercel env add` only.
- **The API needs a stable HTTPS origin first** (`deploy/README.md`, "Docker on a shared VPS"): `HELLOPIE_API_URL` is
  built into the web app, so a name that changes (a `trycloudflare.com` quick tunnel) means a rebuild each time, and
  quick tunnels do not carry Server-Sent Events (the chat stream).
- **Order:** API up -> web app (gives its URL) -> backend `FE_ORIGIN` set to that URL and the backend restarted ->
  landing (needs the web app URL) -> status (needs the API URL) -> Trust Center (no env).

Common setup (run from the repo root):

```sh
REV=$(git rev-parse --short HEAD)
OUT=$(mktemp -d)                       # one clean export per deploy
export_app() { mkdir -p "$OUT/$1" && git archive HEAD -- "apps/$1" | tar -x -C "$OUT" --strip-components=1 && echo "$OUT/$1"; }
V() { npx -y vercel@68.6.0 "$@"; }   # a function: in zsh, V="npx ..." is not split into words
```

`git archive` drops the `apps/` prefix with `--strip-components=1`, so `$OUT/fe` is the web app folder. Each app has
its own `bun.lock`; Vercel sees it and installs with Bun. Framework: Next.js (auto-detected; `apps/trust` pins it in
`vercel.json`).

Pipe values into `vercel env add` so they never land in shell history or a file: `read -rs VAL; printf %s "$VAL" | V env add NAME production --cwd <dir>`.
Public `NEXT_PUBLIC_*` values may be typed directly.

## apps/fe: web app (project `hellopie-fe`)

Next.js 16.4.6, `next build`. The browser calls `/api/v1/*` on the app's own origin and `next.config.js` rewrites it to
`HELLOPIE_API_URL` (proxy mode, `apps/fe/CLAUDE.md`), so the session cookie is first-party and the API may sit on any
site.

| Env | Where | Value |
|---|---|---|
| `HELLOPIE_API_URL` | build time (rewrites) | `https://<api>` (no trailing slash) |
| `FE_PROXY_SECRET` | server runtime (`proxy.ts`), sensitive | same value as `FE_PROXY_SECRET` in the server's `.env.be` |
| `NEXT_PUBLIC_REOWN_PROJECT_ID` | build time, public | Reown project id (WalletConnect); empty = browser wallets only |
| `NEXT_PUBLIC_API_URL` | leave **unset** | set, the browser would call the API directly and lose proxy mode |

```sh
D=$(export_app fe)
V link --yes --project hellopie-fe --cwd "$D"
V env add HELLOPIE_API_URL production --cwd "$D"                 # paste https://<api>
read -rs VAL; printf %s "$VAL" | V env add FE_PROXY_SECRET production --sensitive --cwd "$D"
V env add NEXT_PUBLIC_REOWN_PROJECT_ID production --cwd "$D"
V deploy --prod --cwd "$D"
```

The env is stored on the project, so later deploys only need the `link` and `deploy` lines (a new export each time;
`link` is local to the export). `HELLOPIE_API_URL` and `NEXT_PUBLIC_*` are read at build time: redeploy after changing
them.

Then on the server: `FE_ORIGIN=https://app.hellopie.xyz,https://hellopie-fe.vercel.app,http://localhost:3000` (the public
origins, comma-separated) in `/home/ubuntu/hellopie/.env.be`, and recreate the backend:
`cd /home/ubuntu/hellopie/src/deploy/vps && docker compose -p hellopie up -d --force-recreate --no-deps hellopie-be hellopie-engine`.
Preview deployments get other URLs that are not in `FE_ORIGIN`, so signing in only works on the production URL.

Not tested yet: a long chat stream through Vercel's rewrite.

## apps/landing: landing page (project `hellopie-landing`)

Next.js 16.4.6, static. Env (build time, public), production values since 6 Dec: `NEXT_PUBLIC_APP_URL=https://app.hellopie.xyz`,
`NEXT_PUBLIC_DOCS_URL=https://docs.hellopie.xyz`, `NEXT_PUBLIC_STATUS_URL=https://status.hellopie.xyz`,
`NEXT_PUBLIC_TRUST_URL=https://trust.hellopie.xyz`, `NEXT_PUBLIC_SITE_URL=https://hellopie.xyz` (the code defaults are the
same) and `NEXT_PUBLIC_DEMO_VIDEO_URL=https://youtu.be/MaXS10hd9kE` (shown as a youtube-nocookie embed).

```sh
D=$(export_app landing)
V link --yes --project hellopie-landing --cwd "$D"
V env add NEXT_PUBLIC_APP_URL production --cwd "$D"              # https://app.hellopie.xyz
V deploy --prod --cwd "$D"
```

## apps/status: status page (project `hellopie-status`)

Next.js 16.4.6, rendered on the server and revalidated every 30 s. Env (server runtime, read when the page renders):
`STATUS_API_URL` = `https://api.hellopie.xyz/v1/status` (also the default). Build time, optional: `NEXT_PUBLIC_LANDING_URL`
(`https://hellopie.xyz`) and `NEXT_PUBLIC_SITE_URL` (`https://status.hellopie.xyz`), set on the project on 6 Dec. Never set
`STATUS_FIXTURE` on Vercel.

```sh
D=$(export_app status)
V link --yes --project hellopie-status --cwd "$D"
V env add STATUS_API_URL production --cwd "$D"                   # https://<api>/v1/status
V deploy --prod --cwd "$D"
```

## apps/trust: Trust Center (project `hellopie-trust`)

Next.js 16.4.6; `prebuild` runs `scripts/build-content.mjs` (reads only `content/` in the folder). Env (build time, optional; set on
the project on 6 Dec to the same values as the code defaults): `NEXT_PUBLIC_SITE_URL=https://trust.hellopie.xyz`,
`NEXT_PUBLIC_DOCS_URL=https://docs.hellopie.xyz`, `NEXT_PUBLIC_STATUS_URL=https://status.hellopie.xyz`.
`apps/trust/CLAUDE.md` describes a prebuilt deploy (`vercel build --prod`, then `vercel deploy --prebuilt --prod`);
from a clean export the plain remote build is simpler:

```sh
D=$(export_app trust)
V link --yes --project hellopie-trust --cwd "$D"
V deploy --prod --cwd "$D"
```

## apps/docs: static export (project `hellopie-docs`)

Mintlify can export the site as static files (`mint export`), served on Vercel at https://docs.hellopie.xyz
(first deployed 6 Dec; https://hellopie-docs.vercel.app still works). The export has the pages, search and `llms.txt`; Mintlify hosting's extras (`.md` copies,
`llms-full.txt`, `skill.md`, the MCP server) are not in it.

```sh
D=$(export_app docs)
# The export fetched a stale copy of the remote OpenAPI spec on 6 Dec, so build the Endpoints tab from the
# committed file instead (export copy only; docs.json in the repo keeps the GitHub URL for Mintlify hosting).
git show HEAD:docs/openapi.json > "$D/openapi.json"
sed -i '' 's#"openapi": "https://raw.githubusercontent.com/Lexirieru/hellopie/main/docs/openapi.json"#"openapi": "/openapi.json"#' "$D/docs.json"
(cd "$D" && bunx mint@4.2.1184 export --output "$OUT/docs.zip")
W="$OUT/docs-site"; mkdir -p "$W" && (cd "$W" && unzip -q "$OUT/docs.zip")
rm -f "$W/serve.js" "$W/Start Docs.command" "$W/Start Docs.bat" "$W/README.md"
printf '{"cleanUrls": true, "trailingSlash": false}\n' > "$W/vercel.json"
V link --yes --project hellopie-docs --cwd "$W" && rm -f "$W/.env.local"
V deploy --prod --cwd "$W"
```

Its API playground calls the `servers` in `docs/openapi.json` (`https://api.hellopie.xyz`, HTTPS since 6 Dec). Whether
the backend's CORS lets the docs origin call it from the browser is not checked.

## Domains (live since 6 Dec)

| Project | Name |
|---|---|
| `hellopie-landing` | `hellopie.xyz`, `www.hellopie.xyz` |
| `hellopie-fe` | `app.hellopie.xyz` |
| `hellopie-docs` | `docs.hellopie.xyz` |
| `hellopie-status` | `status.hellopie.xyz` |
| `hellopie-trust` | `trust.hellopie.xyz` |
| (VPS, nginx + Let's Encrypt) | `api.hellopie.xyz` |

The web app's `HELLOPIE_API_URL` is `https://api.hellopie.xyz`; the backend's `FE_ORIGIN` lists `https://app.hellopie.xyz`
first. Another name later: `V domains add <name> --cwd "$D"` (after `link`), the DNS record Vercel prints, then the
env vars above (rebuild) and, for the API's own name, `TELEGRAM_WEBHOOK_BASE` and `MCP_BASE_URL` in `.env.be`.
