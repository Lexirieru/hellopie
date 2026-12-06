// Public URLs on hellopie.xyz (each also answers on its *.vercel.app URL); another domain is an env change
// (NEXT_PUBLIC_* are read at build time).
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://trust.hellopie.xyz'
export const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL || 'https://docs.hellopie.xyz'
export const REPO_URL = 'https://github.com/Lexirieru/hellopie'
export const ISSUES_URL = `${REPO_URL}/issues/new`
export const STATUS_URL = process.env.NEXT_PUBLIC_STATUS_URL || 'https://status.hellopie.xyz'
