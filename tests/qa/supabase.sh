#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
sandbox="$(mktemp -d)"
project="siteforge-qa-$$-$RANDOM"
cd "$sandbox"
supabase=(npx --yes supabase@2.122.1)
cleanup() {
  "${supabase[@]}" stop --no-backup || true
  cd "$root"
  rm -rf -- "$sandbox"
}
trap cleanup EXIT

"${supabase[@]}" init
sed -i "s/^project_id = .*/project_id = \"$project\"/" "$sandbox/supabase/config.toml"
cp -R "$root/supabase/migrations" "$sandbox/supabase/"
"${supabase[@]}" db start
"${supabase[@]}" migration up --local

for test in \
  src/modules/integrations/queue-regression.sql \
  src/modules/portal/verification/portal.sql \
  tests/qa/isolation.sql
do
  docker exec -i "supabase_db_$project" \
    psql -X --set ON_ERROR_STOP=1 --username postgres --dbname postgres \
    < "$root/$test"
  echo "Passed $test"
done
