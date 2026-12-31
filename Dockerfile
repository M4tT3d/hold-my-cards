FROM node:26.15.1-alpine3.24 AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN npm install -g corepack
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate

WORKDIR /app

# Install dependencies reproducibly using pnpm-lock.yaml
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Install production-only dependencies for a smaller runtime image
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

# Build client + SSR bundle and type-check
FROM deps AS builder
COPY . .
RUN pnpm build

# Runtime image (production dependencies only)
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000

RUN npm install -g srvx@1.0.8

COPY --from=builder /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/docker/entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["docker-entrypoint.sh"]
