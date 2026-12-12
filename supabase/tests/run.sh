#!/usr/bin/env bash
# Runs the SQL tests against a real Supabase Postgres image (needs Docker).
#   supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
IMAGE="${PG_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.002}"
NAME=scanly-sql-tests
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw "$IMAGE" >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
echo "waiting for postgres..."
for i in $(seq 1 60); do
  docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && docker exec "$NAME" psql -U supabase_admin -d postgres -c 'select 1 from auth.users limit 1' >/dev/null 2>&1 && break
  sleep 2
done
psql_() { docker exec -i "$NAME" psql -q -U supabase_admin -v ON_ERROR_STOP=1 "$@"; }

echo "== fresh install: schema.sql (twice, to prove it is idempotent) + RLS tests =="
psql_ -d postgres < supabase/schema.sql >/dev/null
psql_ -d postgres < supabase/schema.sql >/dev/null
psql_ -d postgres < supabase/tests/rls.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR|PASSED' 

echo "== upgrade: v1 database + migrate_v1_to_v2.sql (twice) + legacy tests =="
# reset to a v1-era project: empty public schema with Supabase-style default grants
psql_ -d postgres >/dev/null <<'SQL'
delete from auth.users;
drop schema public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
SQL
git show 86981fb:supabase/schema.sql | psql_ -d postgres >/dev/null
psql_ -d postgres -c "insert into inventory (name, sku, qr_code, stock_count, price) values ('Legacy One','leg-sku-1','LEG-1',12,99.50),('Legacy Two','LEG-SKU-2','LEG-2',5,10),('Legacy Zero','LEG-SKU-3','LEG-3',0,5)" >/dev/null
node supabase/build-migration.mjs >/dev/null
psql_ -d postgres < supabase/migrate_v1_to_v2.sql >/dev/null
psql_ -d postgres < supabase/migrate_v1_to_v2.sql >/dev/null
psql_ -d postgres < supabase/tests/legacy.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR|PASSED'
