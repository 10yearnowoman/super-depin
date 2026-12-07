#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  PASS="$(python3 - <<'PY'
import secrets
print(secrets.token_urlsafe(26))
PY
)"
  cat > .env <<EOF
DOMAIN=${1:-ce.depinshe.online}
DEPIN_ADMIN_USER=admin
DEPIN_ADMIN_PASSWORD=${PASS}
EOF
  chmod 600 .env
  echo 'A new administrator password has been generated in .env (do not publish this file).'
fi

python3 deploy/ensure_runtime_secrets.py .env data/assessment.sqlite3
chmod 600 .env
mkdir -p data/reports
# Container runs as uid 10001; host-mounted persistent directory must be writable.
if [[ "$(id -u)" -eq 0 ]]; then
  chown -R 10001:10001 data
elif command -v sudo >/dev/null; then
  sudo chown -R 10001:10001 data
else
  echo 'Please chown ./data to uid 10001 before deploying.'
  exit 1
fi
chmod 700 data
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  docker compose up --build -d
  echo 'Services started. Confirm DNS A record, open TCP ports 80/443, then visit https://'"$(sed -n 's/^DOMAIN=//p' .env)"'/staff/login'
else
  echo 'Docker Compose not installed. See README_DEPLOY.md.'
fi
