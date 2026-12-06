// The browser only talks to this app; `/api/v1/*` is forwarded to the backend (apps/be).
// Going through our own origin keeps the `hn_session` cookie first-party, which also works
// from http://localhost against the hosted API (its cookie is SameSite=Lax and Secure).
// The backend still checks the forwarded Origin header against its FE_ORIGIN list.
const API_URL = (process.env.HELLOPIE_API_URL || "http://localhost:4000").replace(/\/+$/, "")

// The first public name, sent on to the web app's public URL below. Only these exact hosts redirect, so the
// app's own URL (and preview deployments) never match.
const OTHER_HOSTS = ["hellopie.jameshub.fun"]
// The public web app: today's Vercel production URL; a custom domain later is an env change (HELLOPIE_APP_URL).
const APP_URL = (process.env.HELLOPIE_APP_URL || "https://hellopie-fe.vercel.app").replace(/\/+$/, "")
const APP_HOST = new URL(APP_URL).host

/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  // Mind avatars ask for quality 90 (round crops of detailed art); next/image only allows listed ones.
  images: { qualities: [75, 90] },
  // Only when /api/v1 goes through this app (local dev, no NEXT_PUBLIC_API_URL): compressing the
  // forwarded chat stream can hold its events back until the end, so steps, text and Stop's run id
  // came all at once (Ancung, 10 Nov; the cause is not proven). The hosted build calls the API
  // directly and keeps compression.
  compress: Boolean(process.env.NEXT_PUBLIC_API_URL),
  // The forwarded /api/v1 requests otherwise time out after Next's default 30 s with a 500. Creating an ENS name sends
  // several Ethereum Sepolia transactions and took ~70 s (E2E, 6 Dec 2026), so the FE got a 500 for a name that was made.
  experimental: { proxyTimeout: 180_000 },
  // The old name sends visitors to the public web app, because the session cookie is first-party to the
  // app's own origin. A host equal to the target is skipped, so a redirect can never loop.
  async redirects() {
    return OTHER_HOSTS.filter((host) => host !== APP_HOST).map((host) => ({ source: "/:path*", has: [{ type: "host", value: host }], destination: `${APP_URL}/:path*`, permanent: false }))
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_URL}/v1/:path*` }]
  },
}
