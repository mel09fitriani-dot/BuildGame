#!/usr/bin/env bash
# SMART QUEST server launcher for Mac/Linux. Run: bash deploy/laptop/start-server.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/server"
DATA="$ROOT/data"; mkdir -p "$DATA/backups"

command -v node >/dev/null || { echo "Node.js 22 belum terpasang. Pasang dari https://nodejs.org (versi LTS 22 atau lebih baru)."; exit 1; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] || { echo "Node.js $NODE_MAJOR terlalu lama. Butuh versi 22 atau lebih baru."; exit 1; }

# Secret for signing login tokens: created once, kept stable (changing it logs everyone out).
if [ ! -f "$DATA/secret.txt" ]; then
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$DATA/secret.txt"
  chmod 600 "$DATA/secret.txt"
fi
export SMARTQUEST_SECRET="$(cat "$DATA/secret.txt")"
export SMARTQUEST_DB="$DATA/smartquest.db"
export PORT="${PORT:-8080}"

FIRST_RUN=0
if [ ! -f "$SMARTQUEST_DB" ]; then
  FIRST_RUN=1
  echo "=== Pertama kali: buat akun administrator ==="
  read -r -p "Username admin: " ADMIN_USER
  while true; do
    read -r -s -p "Password admin (minimal 12 karakter): " ADMIN_PASSWORD; echo
    [ "${#ADMIN_PASSWORD}" -ge 12 ] && break
    echo "Terlalu pendek."
  done
  export ADMIN_USER ADMIN_PASSWORD
fi

[ "$FIRST_RUN" = 1 ] && node --disable-warning=ExperimentalWarning scripts/import-questions.js
# Backup on every start (the last 30 are kept).
[ "$FIRST_RUN" = 0 ] && node --disable-warning=ExperimentalWarning scripts/backup.js "$DATA/backups" || true
ls -1t "$DATA/backups" 2>/dev/null | tail -n +31 | while read -r f; do rm -f "$DATA/backups/$f"; done

echo "Server berjalan di http://localhost:$PORT  (dashboard admin: http://localhost:$PORT/admin)"
echo "Biarkan jendela ini terbuka. Tekan Ctrl+C untuk berhenti."
exec node --disable-warning=ExperimentalWarning src/server.js
