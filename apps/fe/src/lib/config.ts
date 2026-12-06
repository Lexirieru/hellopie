// The network comes from the backend at runtime (src/lib/chain.ts, GET /v1/chain); nothing chain-specific lives here.

/** The public status page (apps/status, #303): whether HelloPie and the services it runs on answer. Read at build time;
 *  unset, the public status page (status.hellopie.xyz). */
export const STATUS_URL = process.env.NEXT_PUBLIC_STATUS_URL || "https://status.hellopie.xyz"
