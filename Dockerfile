# syntax=docker/dockerfile:1
FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9 AS base
WORKDIR /app
ENV TZ=Asia/Riyadh NEXT_TELEMETRY_DISABLED=1

FROM base AS builder
ENV CI=true LEFTHOOK=0
RUN npm install --global pnpm@9.15.4
COPY package.json pnpm-lock.yaml .npmrc ./
RUN --mount=type=cache,id=roznama-pnpm,target=/pnpm/store \
    pnpm install --store-dir=/pnpm/store --frozen-lockfile
COPY . .
RUN pnpm build

FROM base AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*
ARG ROZNAMA_REVISION
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 ROZNAMA_REVISION=${ROZNAMA_REVISION}
COPY --from=builder --chown=node:node /app/.next/standalone/ ./
COPY --from=builder --chown=node:node /app/dist/jobs/ ./jobs/
COPY --from=builder --chown=node:node /app/drizzle/ ./drizzle/
EXPOSE 3000
USER node
CMD ["node", "server.js"]
