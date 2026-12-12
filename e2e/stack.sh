#!/usr/bin/env bash
# Local Supabase-like stack for browser tests: Postgres (+ schema.sql), GoTrue, PostgREST and a tiny
# CORS proxy on http://127.0.0.1:55421. Uses the Docker images the Supabase CLI uses.
#   e2e/stack.sh up | down
set -euo pipefail
cd "$(dirname "$0")/.."
NET=scanly-e2e
PG_IMAGE="${PG_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.002}"
AUTH_IMAGE="${AUTH_IMAGE:-public.ecr.aws/supabase/gotrue:v2.198.0}"
REST_IMAGE="${REST_IMAGE:-public.ecr.aws/supabase/postgrest:v16.6}"
SECRET="super-secret-jwt-token-with-at-least-32-characters-long"

down() {
  [ -f e2e/.proxy.pid ] && kill "$(cat e2e/.proxy.pid)" 2>/dev/null || true
  rm -f e2e/.proxy.pid
  docker rm -f scanly-e2e-db scanly-e2e-auth scanly-e2e-rest >/dev/null 2>&1 || true
  docker network rm $NET >/dev/null 2>&1 || true
}

case "${1:-up}" in
  down) down ;;
  up)
    down
    docker network create $NET >/dev/null
    docker run -d --name scanly-e2e-db --network $NET -e POSTGRES_PASSWORD=pw "$PG_IMAGE" >/dev/null
    for i in $(seq 1 60); do
      docker exec scanly-e2e-db psql -U supabase_admin -d postgres -c 'select 1 from auth.users limit 1' >/dev/null 2>&1 && break; sleep 2
    done
    docker exec scanly-e2e-db psql -q -U supabase_admin -d postgres -c "alter role supabase_auth_admin with password 'pw'; alter role authenticator with password 'pw';" >/dev/null
    docker run -d --name scanly-e2e-auth --network $NET \
      -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:55421 \
      -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:pw@scanly-e2e-db:5432/postgres" \
      -e GOTRUE_SITE_URL=http://localhost:3100 -e GOTRUE_URI_ALLOW_LIST="http://localhost:3100/**" \
      -e GOTRUE_JWT_SECRET="$SECRET" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
      -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_DISABLE_SIGNUP=false -p 55499:9999 "$AUTH_IMAGE" >/dev/null
    for i in $(seq 1 60); do curl -sf http://127.0.0.1:55499/health >/dev/null 2>&1 && break; sleep 2; done
    # schema goes in after GoTrue has run its own migrations on auth.*
    docker exec -i scanly-e2e-db psql -q -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/schema.sql >/dev/null 2>&1
    docker run -d --name scanly-e2e-rest --network $NET \
      -e PGRST_DB_URI="postgres://authenticator:pw@scanly-e2e-db:5432/postgres" -e PGRST_DB_SCHEMAS=public \
      -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$SECRET" -p 55498:3000 "$REST_IMAGE" >/dev/null
    for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:55498/ && break; sleep 1; done
    SECRET="$SECRET" node e2e/proxy.mjs >/dev/null 2>&1 &
    echo $! > e2e/.proxy.pid
    sleep 1
    echo "stack is up: http://127.0.0.1:55421"
    ;;
esac
