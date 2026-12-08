#!/usr/bin/env bash
set -euo pipefail

# Idempotent Garage S3 bootstrap script for Hold My Cards.
# Initializes the single-node layout, imports the configured access keypair,
# creates the target bucket, and grants read/write/owner permissions.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

BUCKET="${S3_BUCKET:-yugioh-cards}"
ACCESS_KEY="${S3_ACCESS_KEY:?S3_ACCESS_KEY must be set}"
SECRET_KEY="${S3_SECRET_KEY:?S3_SECRET_KEY must be set}"
KEY_NAME="hold-my-cards-app"

garage_cmd() {
  docker compose exec -T garage /garage "$@"
}

echo "Waiting for Garage container to respond..."
for _ in $(seq 1 30); do
  if garage_cmd status >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

STATUS_OUT="$(garage_cmd status)"
NODE_ID="$(echo "$STATUS_OUT" | awk '/^[0-9a-f]{16}[[:space:]]/ { print $1; exit }')"

if [[ -z "$NODE_ID" ]]; then
  echo "Failed to determine Garage node ID from status output:" >&2
  echo "$STATUS_OUT" >&2
  exit 1
fi

echo "Found Garage node: $NODE_ID"

if echo "$STATUS_OUT" | grep -q "NO ROLE ASSIGNED"; then
  echo "Assigning Garage layout..."
  garage_cmd layout assign -z dc1 -c 1G "$NODE_ID"
  garage_cmd layout apply --version 1
else
  echo "Garage layout already assigned."
fi

if garage_cmd key info "$ACCESS_KEY" >/dev/null 2>&1; then
  echo "Access key $ACCESS_KEY already exists."
else
  echo "Importing access key $ACCESS_KEY..."
  garage_cmd key import --yes -n "$KEY_NAME" "$ACCESS_KEY" "$SECRET_KEY"
fi

if garage_cmd bucket info "$BUCKET" >/dev/null 2>&1; then
  echo "Bucket '$BUCKET' already exists."
else
  echo "Creating bucket '$BUCKET'..."
  garage_cmd bucket create "$BUCKET"
fi

echo "Granting read/write/owner permissions on '$BUCKET' to $ACCESS_KEY..."
garage_cmd bucket allow --read --write --owner "$BUCKET" --key "$ACCESS_KEY"

echo "Garage S3 bootstrap complete."
