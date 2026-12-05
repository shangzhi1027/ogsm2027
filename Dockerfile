# syntax=docker/dockerfile:1
FROM node:24-slim AS builder

WORKDIR /app
RUN corepack enable

ARG VITE_DEMO_MODE=false
ARG VITE_BASE_PATH=/
ARG VITE_ALLOW_REGISTRATION=false
ENV VITE_DEMO_MODE=${VITE_DEMO_MODE} \
    VITE_BASE_PATH=${VITE_BASE_PATH} \
    VITE_ALLOW_REGISTRATION=${VITE_ALLOW_REGISTRATION}

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

RUN pnpm build

FROM node:24-slim AS runner

WORKDIR /app
RUN corepack enable

ENV NODE_ENV=production
ENV PORT=3001
ENV OGSMT_DB_PATH=/app/data/ogsmt.sqlite
ENV OGSMT_STATIC_DIR=/app/apps/web/dist

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml /app/pnpm-lock.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/domain ./packages/domain
COPY --from=builder /app/apps/api ./apps/api
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /app/data
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["pnpm", "--filter", "@ogsmt/api", "start"]
