# syntax=docker/dockerfile:1
# HelloPie backend (apps/be). Build context: the repo root (or the shipped copy in /home/ubuntu/hellopie/src).
# No env file is copied: the container gets its env from /home/ubuntu/hellopie/.env.be at run time.

FROM oven/bun:1.3.9-slim AS bun

FROM node:24.22.1-slim AS deps
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app/apps/be
COPY apps/be/package.json apps/be/bun.lock ./
RUN bun install --frozen-lockfile \
 && rm -rf node_modules/typescript node_modules/@typescript /root/.bun/install/cache

FROM node:24.22.1-slim
ENV NODE_ENV=production
WORKDIR /app
# apps/be/src/chain.ts reads chains/chains.json, chains/abi/*.json and sc/deployments/<chainId>.json three levels
# above apps/be/src; server.ts reads REVISION from the same root (written by deploy/vps/deploy.sh).
COPY chains/ chains/
COPY sc/deployments/ sc/deployments/
COPY REVISION REVISION
COPY apps/be/ apps/be/
COPY --from=deps /app/apps/be/node_modules apps/be/node_modules
USER node
WORKDIR /app/apps/be
EXPOSE 4000
# Applies migrations at start, like `bun run dev`.
CMD ["node", "--import", "tsx", "src/server.ts"]
