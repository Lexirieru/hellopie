import { NextResponse, type NextRequest } from "next/server"

// Proxy mode (web app on Vercel, NEXT_PUBLIC_API_URL unset): `/api/v1/*` is forwarded to the backend by the rewrite in
// next.config.js, so the backend sees Vercel's address for every visitor and its per-IP limits (sign-in challenges,
// runs) would be shared by all of them. This passes the visitor's address in X-HelloPie-Client-IP with the shared
// secret FE_PROXY_SECRET (server-only, same value in the backend's be.env); the backend ignores the header without it.
// Vercel sets X-Real-IP / X-Forwarded-For itself, so a visitor cannot choose them. Without the secret (local dev) the
// request passes unchanged, apart from dropping any copy of the two headers the browser sent.
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.delete("x-hellopie-client-ip")
  headers.delete("x-hellopie-proxy-secret")
  const secret = (process.env.FE_PROXY_SECRET ?? "").trim()
  const ip = (request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim()
  if (secret && ip) {
    headers.set("x-hellopie-client-ip", ip)
    headers.set("x-hellopie-proxy-secret", secret)
  }
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: "/api/v1/:path*",
}
