# syntax=docker/dockerfile:1
# HelloPie engine (engine/). Build context: the repo root (or the shipped copy in /home/ubuntu/hellopie/src).
# Dependencies are installed with Bun (the lockfile the repo commits), the server runs on Node with tsx, as in dev.
# No env file is copied: the container gets its env from /home/ubuntu/hellopie/.env.engine at run time.

FROM oven/bun:1.3.9-slim AS bun

FROM node:24.22.1-slim AS deps
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app/engine
COPY engine/package.json engine/bun.lock ./
# tsx stays (it runs the server); the TypeScript compiler is only for typecheck. The Bun cache is dropped in the same
# layer so it never lands in the build cache on a small disk.
RUN bun install --frozen-lockfile \
 && rm -rf node_modules/typescript node_modules/@typescript /root/.bun/install/cache

FROM node:24.22.1-slim
ENV NODE_ENV=production
WORKDIR /app
# engine/src/chainTools.ts reads chains/chains.json two levels above engine/src.
COPY chains/ chains/
COPY engine/ engine/
COPY --from=deps /app/engine/node_modules engine/node_modules
USER node
WORKDIR /app/engine
EXPOSE 4100
CMD ["node", "--import", "tsx", "src/server.ts"]
