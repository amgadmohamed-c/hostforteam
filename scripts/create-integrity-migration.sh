#!/bin/sh
# Creates the "integrity" migration and fills it with prisma/sql/integrity.sql, replacing the manual
# copy/paste step. Run once after the first `prisma migrate dev --name init`, then COMMIT prisma/migrations.
set -eu
if ls prisma/migrations/*_integrity >/dev/null 2>&1; then
  echo "An integrity migration already exists; refusing to create a second one." >&2
  exit 1
fi
npx prisma migrate dev --create-only --name integrity
dir=$(ls -d prisma/migrations/*_integrity)
cat prisma/sql/integrity.sql > "$dir/migration.sql"
echo "Filled $dir/migration.sql. Now run: npx prisma migrate dev   (and commit prisma/migrations)"
