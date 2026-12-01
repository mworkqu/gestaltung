#!/bin/bash
# Daily website report — saves this morning's numbers to a dated file.
# Called once a day by launchd (com.gestaltung.daily-report). Hits the local
# server directly (GET /api/internal/daily-report), so it still runs if the
# Cloudflare tunnel is down. Read-only: the route only selects.
#
# The file (logs/daily-report/YYYY-MM-DD.json) is what the daily analysis in
# the Claude app reads, together with the access log and the error logs. It
# holds business data, so the folder is private to this user. Files older than
# 60 days are removed.
set -u
BASE="$(cd "$(dirname "$0")/.." && pwd)"
ENV="$BASE/gestaltung-live/.env.local"
OUT_DIR="$BASE/logs/daily-report"
LOG="$BASE/logs/daily-report.log"
URL="http://127.0.0.1:3000/api/internal/daily-report"
mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$*" >> "$LOG"; }

SECRET=$(sed -n 's/^CRON_SECRET=//p' "$ENV" | head -1 | tr -d '"'"'"'\r')
if [ -z "${SECRET:-}" ]; then
  log "ERROR CRON_SECRET missing from .env.local — not calling the route"
  exit 1
fi

DAY=$(date '+%Y-%m-%d')
TMP="$OUT_DIR/.$DAY.json.tmp"
CODE=$(curl -sS --max-time 120 -o "$TMP" -w '%{http_code}' \
  -H "Authorization: Bearer $SECRET" "$URL" 2>>"$LOG")

if [ "$CODE" = "200" ] && [ -s "$TMP" ]; then
  chmod 600 "$TMP"
  mv "$TMP" "$OUT_DIR/$DAY.json"
  log "saved $DAY.json ($(wc -c < "$OUT_DIR/$DAY.json" | tr -d ' ') bytes)"
  find "$OUT_DIR" -name '*.json' -mtime +60 -delete
  exit 0
fi

rm -f "$TMP"
log "ERROR HTTP ${CODE:-none} — no report saved for $DAY"
exit 1
