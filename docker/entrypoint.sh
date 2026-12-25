#!/bin/sh
set -eu

echo "Pushing Drizzle schema to PostgreSQL..."
pnpm exec drizzle-kit push --force

echo "Starting Hold My Cards on port ${PORT:-3000}..."
exec srvx --prod --host 0.0.0.0 --port "${PORT:-3000}" -s ../client dist/server/server.js
