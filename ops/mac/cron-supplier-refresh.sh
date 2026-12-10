#!/bin/bash
# Mouser + DigiKey price/stock refresh — one batch. Called once a day by
# launchd (com.gestaltung.cron.supplier). Hits the local server directly, so it
# still runs if the Cloudflare tunnel is down.
#
# This one spends real supplier quota: Mouser allows roughly 1000 calls a day
# and the route takes at most 25 parts per supplier per run. The route also
# refuses a second run inside 20 hours, so a missed firing that launchd replays
# later, or a double firing, cannot double-spend the quota.
#
# Matches cron-voltaat.sh deliberately: same secret handling, same redaction,
# same jitter. Read that one too if you change either.
set -u
BASE="$(cd "$(dirname "$0")/.." && pwd)"
ENV="$BASE/gestaltung-live/.env.local"
LOG="$BASE/logs/cron-supplier-refresh.log"
URL="http://127.0.0.1:3000/api/cron/supplier-refresh"
mkdir -p "$BASE/logs"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$*" >> "$LOG"; }

SECRET=$(sed -n 's/^CRON_SECRET=//p' "$ENV" | head -1 | tr -d '"'"'"'\r')
if [ -z "${SECRET:-}" ]; then
  log "ERROR CRON_SECRET missing from .env.local — not calling the route"
  exit 1
fi

# launchd's StartCalendarInterval has no Second field, so every firing lands on
# :00 exactly — a round clock tick is what an automated client looks like to a
# supplier API. A random 0-59 s wait makes the arrival time unpredictable. The
# config check above runs first, so a missing secret is reported immediately.
JITTER=$((RANDOM % 60))
log "waiting ${JITTER}s before the request"
sleep "$JITTER"

BODY=$(curl -sS --max-time 900 -o - -w '\n__CODE__%{http_code}' \
  -H "Authorization: Bearer $SECRET" "$URL" 2>&1)
CODE=${BODY##*__CODE__}
BODY=${BODY%$'\n'__CODE__*}

# Never let the secret reach the log, whatever the route echoes back.
BODY=${BODY//$SECRET/[redacted]}
log "HTTP $CODE ${BODY:0:500}"
case "$CODE" in 200|204) exit 0;; *) exit 1;; esac
