# Multi-stage: dependencies, then the build, then a small runtime that holds
# only the standalone server (no dev dependencies, no source).

FROM node:22-alpine AS base
# Download pnpm once, here, so every later stage reuses it from this cached
# layer instead of fetching it again. Keep the version in step with
# "packageManager" in package.json.
RUN corepack enable && corepack prepare pnpm@10.27.0 --activate
WORKDIR /app

# --- Dependencies -----------------------------------------------------
FROM base AS deps
# Copied on their own so the install layer is cached until the lockfile changes.
COPY package.json pnpm-lock.yaml ./
# The cache mount keeps pnpm's download store between builds, so a flaky or slow
# connection only costs the packages that failed, not all ~670 again. Retries
# and a longer timeout cover a slow registry; low concurrency stops parallel
# downloads starving each other on a thin link.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm config set store-dir /pnpm-store \
    && pnpm install --frozen-lockfile \
       --package-import-method=copy \
       --network-concurrency=4 \
       --fetch-retries=6 \
       --fetch-retry-mintimeout=5000 \
       --fetch-timeout=120000

# --- Build ------------------------------------------------------------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_* values are baked into the browser bundle at build time, so
# they must be passed here — setting them on the running container is too late.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ARG NEXT_PUBLIC_GTM_ID
ARG NEXT_PUBLIC_META_PIXEL_ID
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_PUBLIC_GTM_ID=$NEXT_PUBLIC_GTM_ID \
    NEXT_PUBLIC_META_PIXEL_ID=$NEXT_PUBLIC_META_PIXEL_ID \
    NEXT_TELEMETRY_DISABLED=1
# The build downloads the Google Fonts. On a dropped connection Next.js fails
# with the misleading "next/font/google queries have exactly one entry", so try
# again twice before giving up. A real code error still fails, just later.
RUN pnpm build \
    || (echo "Build failed, retrying in 15s…" && sleep 15 && pnpm build) \
    || (echo "Build failed, retrying in 45s…" && sleep 45 && pnpm build)

# --- Runtime ----------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
# Resized photos (next/image) are cached here. Created and owned by `app` so a
# volume mounted on it is writable, and the cache survives redeploys.
RUN mkdir -p /app/.next/cache && chown -R app:app /app/.next/cache
USER app

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1
CMD ["node", "server.js"]
