#!/bin/sh
# Seed the live demo database (Neon) with the Fernway help center, demo conversations and the
# read-only demo viewer. The public API runs with DEMO_MODE=true (no uploads), so this runs the
# API image locally against Neon with demo mode off, then stops it.
#
#   NEON_ENV=.env.neon SITE=https://rag-support-copilot-sandy.vercel.app sh showcase/demo/seed_live.sh
#
# .env.neon (git-ignored) holds DATABASE_URL=<Neon direct connection string>; GEMINI_API_KEY comes
# from .env. Re-running adds a second copy of the conversations; reset first with
# `--reset` (deletes all sources, conversations and leads in that database).
set -eu
cd "$(dirname "$0")/../.."
: "${NEON_ENV:=.env.neon}"
: "${SITE:?set SITE to the deployed admin app (serves the store at /demo), e.g. https://rag-support-copilot-sandy.vercel.app}"
IMAGE="${IMAGE:-rag-support-copilot-api:dev}"
NAME=rsc-seed-live

docker rm -f "$NAME" >/dev/null 2>&1 || true
# GEMINI_API_KEY from .env, DATABASE_URL from $NEON_ENV (later file wins).
docker run -d --name "$NAME" --env-file .env --env-file "$NEON_ENV" \
  -e DEMO_MODE=false -e WORKER_MODE=embedded -e LLM_PROVIDER=gemini -e PRODUCT_NAME=Fernway \
  -e ALLOWED_ORIGINS="$SITE" -e ADMIN_ORIGIN="$SITE" -e COOKIE_SECURE=false \
  "$IMAGE" >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

echo "waiting for the API (runs migrations on Neon)…"
i=0
until docker exec "$NAME" python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/ready')" 2>/dev/null; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { docker logs --tail 30 "$NAME"; exit 1; }
  sleep 2
done

if [ "${1:-}" = "--reset" ]; then
  docker exec "$NAME" python -c "
import asyncio
from sqlalchemy import text
from app.db import session_scope
async def main():
    async with session_scope() as s:
        await s.execute(text('TRUNCATE uploads, sources, chunks, jobs, conversations, messages, leads RESTART IDENTITY CASCADE'))
asyncio.run(main())
print('reset: sources, conversations, leads and jobs deleted')"
fi

# A throwaway admin for the uploads (random password, never shown) and the demo viewer.
PW=$(docker exec "$NAME" python -c "import secrets;print(secrets.token_urlsafe(24))")
docker exec -e ADMIN_PASSWORD="$PW" "$NAME" python -m app.cli create-admin --email seed@fernway.example --role admin >/dev/null
docker exec -e ADMIN_PASSWORD="$(docker exec "$NAME" python -c "import secrets;print(secrets.token_urlsafe(24))")" \
  "$NAME" python -m app.cli create-admin --email demo@fernway.example --role editor >/dev/null

docker cp showcase/demo/helpcenter "$NAME":/tmp/helpcenter
docker exec -i -e ADMIN_EMAIL=seed@fernway.example -e ADMIN_PASSWORD="$PW" \
  -e SEED_ORIGIN="$SITE" -e SEED_CANONICAL="$SITE/demo/help/{stem}.html" \
  "$NAME" python - < showcase/demo/seed_demo.py

# The seed admin is only needed above: switch it off.
docker exec "$NAME" python -c "
import asyncio
from sqlalchemy import text
from app.db import session_scope
async def main():
    async with session_scope() as s:
        await s.execute(text(\"UPDATE users SET is_active = false WHERE email = 'seed@fernway.example'\"))
        await s.execute(text(\"DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = 'seed@fernway.example')\"))
asyncio.run(main())"
echo "done: Fernway help center, demo conversations and demo@fernway.example (viewer) are on Neon"
