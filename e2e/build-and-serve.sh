#!/usr/bin/env bash
# Builds Scanly against the local e2e stack and serves it on :3100 (production build, so the service worker is active).
set -euo pipefail
cd "$(dirname "$0")/.."
eval "$(node -e 'import("./e2e/env.mjs").then(m=>{console.log(`export NEXT_PUBLIC_SUPABASE_URL=${m.SUPABASE_URL} NEXT_PUBLIC_SUPABASE_ANON_KEY=${m.ANON_KEY} NEXT_PUBLIC_APP_URL=${m.APP_URL}`)})')"
npm run build >/dev/null 2>&1
exec npx next start -p 3100
