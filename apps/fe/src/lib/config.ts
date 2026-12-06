// The network comes from the backend at runtime (src/lib/chain.ts, GET /v1/chain); nothing chain-specific lives here.

/** The public status page (apps/status, #303): whether HelloPie and the services it runs on answer. Read at build time;
 *  unset, today's Vercel deployment (a custom domain later is an env change). */
export const STATUS_URL = process.env.NEXT_PUBLIC_STATUS_URL || "https://hellopie-status.vercel.app"
