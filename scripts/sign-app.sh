#!/usr/bin/env bash
# Adds appinfo/signature.json to build/nemux_talk and packs it again, with Nextcloud's own tool.
# The key comes from the environment: APP_PRIVATE_KEY and APP_CERTIFICATE, both as PEM text.
set -euo pipefail
: "${APP_PRIVATE_KEY:?}" "${APP_CERTIFICATE:?}"
cd "$(dirname "$0")/.."
keys=$(mktemp -d)
trap 'rm -rf "$keys"' EXIT
(
  umask 077
  printf '%s\n' "$APP_PRIVATE_KEY" >"$keys/app.key"
  printf '%s\n' "$APP_CERTIFICATE" >"$keys/app.crt"
)
# occ reads its own files as the user that owns them, root inside of this throwaway container.
docker run --rm --network none --entrypoint php -v "$keys:/keys:ro" -v "$PWD/build/nemux_talk:/app" \
  "${NEXTCLOUD_IMAGE:-nextcloud:34.0.7-apache}" /usr/src/nextcloud/occ integrity:sign-app \
  --path=/app --privateKey=/keys/app.key --certificate=/keys/app.crt
[ -s build/nemux_talk/appinfo/signature.json ]
node scripts/package-app.mjs --pack-only
