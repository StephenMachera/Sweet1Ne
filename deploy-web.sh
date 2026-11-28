#!/bin/bash
# Manual frontend deploy — build here, push to GHCR, pull and restart on the VPS.
# The NEXT_PUBLIC_* values are baked into the browser bundle at build time, so
# they are read from sweet1ne-frontend/.env.production and passed as build
# args — not set on the server. .env.local is never used: it points at
# localhost and the dev Supabase project.
#
# ── One-time cutover from Vercel (do these in order) ──────────────────────
#  1. Run this script once, then on the VPS:  docker compose up -d web
#  2. Point DNS for sweet1ne.com and www at the VPS (same IP as the API).
#  3. Issue the certificate (nginx must already serve :80 for the challenge):
#       docker compose run --rm certbot certonly --webroot -w /var/www/certbot \
#         -d sweet1ne.com -d www.sweet1ne.com
#  4. cp nginx/web.conf.example nginx/conf.d/web.conf
#       docker compose exec nginx nginx -t && docker compose exec nginx nginx -s reload
#  5. API .env on the VPS: add https://sweet1ne.com and https://www.sweet1ne.com
#     to BACKEND_CORS_ORIGINS, then  docker compose up -d api
#  6. Supabase → Authentication → URL configuration: set Site URL and the
#     redirect URLs to https://sweet1ne.com (invites and password resets).
#  7. Cloudflare Turnstile: add sweet1ne.com to the site key's domains.

set -e

IMAGE="ghcr.io/stephenmachera/sweet1ne-web:latest"
SERVER="sweet1ne@167.233.252.230"
KEY="$HOME/.ssh/sweet1ne"

cd ~/Desktop/Sweet1NE/sweet1ne-frontend

ENV_FILE=.env.production
if [ ! -f "$ENV_FILE" ]; then
  echo "Missing sweet1ne-frontend/$ENV_FILE — create it with the production values:" >&2
  echo "  NEXT_PUBLIC_API_URL=https://api.sweet1ne.com/api/v1" >&2
  echo "  NEXT_PUBLIC_SUPABASE_URL=…  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=…" >&2
  echo "  NEXT_PUBLIC_TURNSTILE_SITE_KEY=…  NEXT_PUBLIC_GTM_ID=…  NEXT_PUBLIC_META_PIXEL_ID=…" >&2
  exit 1
fi
set -a; . "./$ENV_FILE"; set +a

echo "→ Building"
docker build -t "$IMAGE" \
  --build-arg NEXT_PUBLIC_API_URL="$NEXT_PUBLIC_API_URL" \
  --build-arg NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
  --build-arg NEXT_PUBLIC_TURNSTILE_SITE_KEY="$NEXT_PUBLIC_TURNSTILE_SITE_KEY" \
  --build-arg NEXT_PUBLIC_GTM_ID="$NEXT_PUBLIC_GTM_ID" \
  --build-arg NEXT_PUBLIC_META_PIXEL_ID="$NEXT_PUBLIC_META_PIXEL_ID" \
  .

echo "→ Pushing"
docker push "$IMAGE"

echo "→ Deploying"
ssh -i "$KEY" "$SERVER" "cd ~/sweet1ne-backend && docker compose pull web && docker compose up -d web && docker image prune -f"

echo "→ Checking"
sleep 5
curl -sI https://sweet1ne.com | head -n 1
