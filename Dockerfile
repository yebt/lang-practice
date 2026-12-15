FROM oven/bun:1.4.5-slim AS base
WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/engine/package.json packages/engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS web
RUN bun install --frozen-lockfile
COPY packages packages
COPY apps/web apps/web
RUN bun run build

FROM base
RUN bun install --frozen-lockfile --production --filter @lp/api
COPY packages packages
COPY apps/api apps/api
COPY --from=web /app/apps/web/dist apps/web/dist

# A named volume mounted here takes this owner the first time.
RUN mkdir /data && chown bun:bun /data
VOLUME /data
USER bun

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/data/language-practice.db
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD ["bun", "-e", "const r = await fetch(`http://127.0.0.1:${process.env.PORT}/api/status`); process.exit(r.ok ? 0 : 1)"]

# Not through `bun run`, so that the server receives the stop signal and closes the database.
CMD ["bun", "apps/api/src/index.ts"]
