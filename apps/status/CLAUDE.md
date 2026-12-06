# CLAUDE.md — apps/status

The public status page, live at **https://status.hellopie.xyz** (Vercel project `hellopie-status`; `https://hellopie-status.vercel.app` still works): whether HelloPie and the services it runs on answer: `hellopie-api`, `hellopie-engine` (group HelloPie), `nearai-chat`, `nearai-embeddings` (AI, NEAR AI Cloud private TEE), `base-rpc`, `x402-facilitator`, `uniswap-quote` (Base: Base Sepolia RPC, the x402 facilitator, Uniswap USDC/EURC quotes through QuoterV2), `tee-explorer` (Partners, shown as "Other services"). The list and impact lines live in `apps/be/src/status.ts`; `lib/fixture.ts` copies them. Built 13 Nov 2026 after two outages from outside our code in one night; now checks the Base Sepolia services (the backend list in `apps/be/src/status.ts` must use the same ids). Owner: Axel. Root rules in `/CLAUDE.md` also apply.

**Update this file in the same PR whenever you change setup, commands, env vars, the data contract or where it is deployed.**

## How it works

- The **backend** probes every service every 5 minutes, keeps 8 days of results and serves them at `GET /v1/status` (`https://api.hellopie.xyz/v1/status`) (public, CORS `*`, cached 30 s; contract in `docs/api-contract.md` and `lib/status.ts`). This app only reads that.
- One server-rendered page (`app/page.tsx`), revalidated every 30 s (`revalidate`), so it works without JavaScript. A small client component (`AutoRefresh.tsx`) refreshes it every minute while the tab is visible.
- If the status API can't be read, the page says so ("Can't reach the status API"); it never shows everything as down.
- 48 bars of 30 minutes (the last 24 h), each the worst check in it; uptime counts slow answers as up. A down service shows its `impact` line (what users see); a slow one says it still works.
- Polish (Ancung, 13 Nov): no "·" separators and no status dots; each row reads the latency in grey, then the state in its colour. The banner has a small **Live** label and "Updated just now" under 10 s (`ago`). The backend's "Partners" group shows as **Other services** (`GROUP_LABEL`; we use those services, with no partnership). Group headings are sentence case. No Open app button: the header is the brand only (Axel, #318). Scrollbars match apps/fe (thin thumb, no arrows, no track). A hovered bar widens a little (`flex-grow` 2.4, 180 ms) as its neighbours make room; none with reduced motion or on touch screens.
- **Phones:** a tap on a bar opens its half hour in a sheet from the bottom (`app/BarSheet.tsx`), with the tooltip's own lines under the service's name (read from the tooltip already in the bar, so the two never disagree); the tapped bar gets an outline; the scrim, Close, Esc or a swipe down closes it. Desktop clicks don't open it.
- **Hover a bar** for its half hour: time range, state, about how long it was bad (`bad` checks × 5 min), the last problem's detail and how many checks ran (optional bucket fields `checks`, `bad`, `detail`). CSS only; hidden on touch screens. Times are UTC everywhere, said so on the page, since it is rendered on the server.
- **Past incidents:** the backend's `incidents` (runs of failed checks of one service, last 7 days) listed by UTC day like status.claude.com, Ongoing or Resolved with the duration; a quiet day reads "No incidents reported."
- Styles: plain CSS (`app/globals.css`) with the web app's Stone & Lime tokens, light and dark by `prefers-color-scheme`. Icons are the landing's.

## Commands

```sh
bun install
bun run dev                      # http://localhost:3200, reads STATUS_API_URL
STATUS_FIXTURE=1 bun run dev     # sample data (made-up outages on the real service list), no backend needed
bun run typecheck
bun run test                     # node:test, lib/ only
bun run build
```

## Env

- `STATUS_API_URL`: where `/v1/status` lives. Default `https://api.hellopie.xyz/v1/status` (the VPS API); for a local backend `http://localhost:4000/v1/status`.
- `NEXT_PUBLIC_LANDING_URL`, `NEXT_PUBLIC_SITE_URL` (optional, build time): the header brand link and this page's own URL (`metadataBase`); defaults `https://hellopie.xyz` and `https://status.hellopie.xyz`.
- `STATUS_FIXTURE=1`: use `lib/fixture.ts` instead of the API (local work only).

## Deploy

On **Vercel**, project `hellopie-status`, https://status.hellopie.xyz, deployed from a clean `git archive` export (`deploy/vercel.md`). Production env (6 Dec 2026): `STATUS_API_URL=https://api.hellopie.xyz/v1/status`, `NEXT_PUBLIC_LANDING_URL=https://hellopie.xyz`, `NEXT_PUBLIC_SITE_URL=https://status.hellopie.xyz`.
