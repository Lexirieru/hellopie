// Public URLs. The *.vercel.app names are today's live deployments; a custom domain later is an env change
// (NEXT_PUBLIC_* are read at build time).
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hellopie-trust.vercel.app'
export const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL || 'https://hellopie-docs.vercel.app'
export const REPO_URL = 'https://github.com/Lexirieru/hellopie'
export const ISSUES_URL = `${REPO_URL}/issues/new`
export const STATUS_URL = process.env.NEXT_PUBLIC_STATUS_URL || 'https://hellopie-status.vercel.app'
