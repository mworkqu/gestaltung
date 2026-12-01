#!/bin/bash
# One scheduled job. Called by launchd as: cron-job.sh <route-name>
#
# The five routes that vercel.json used to run and nothing has run since we
# left Vercel. Modelled on cron-voltaat.sh, which stays separate because its
# schedule and its outside-request budget are its own.
#
# Hits the local server directly, so a job still runs if the Cloudflare tunnel
# is down. Every route is a plain GET that checks the bearer header itself.
set -u

NAME="${1:-}"
case "$NAME" in
  supplier-refresh|delivery-promises|notifications|anonymous-cleanup|youtube-retire) ;;
  *) echo "usage: cron-job.sh <supplier-refresh|delivery-promises|notifications|anonymous-cleanup|youtube-retire>" >&2; exit 2;;
esac

BASE="$(cd "$(dirname "$0")/.." && pwd)"
ENV="$BASE/gestaltung-live/.env.local"
LOG="$BASE/logs/cron-$NAME.log"
URL="http://127.0.0.1:3000/api/cron/$NAME"
mkdir -p "$BASE/logs"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$*" >> "$LOG"; }

SECRET=$(sed -n 's/^CRON_SECRET=//p' "$ENV" | head -1 | tr -d '"'"'"'\r')
if [ -z "${SECRET:-}" ]; then
  log "ERROR CRON_SECRET missing from .env.local — not calling the route"
  exit 1
fi

# Long, because delivery-promises and notifications send email one at a time
# and youtube-retire waits on the YouTube API.
BODY=$(curl -sS --max-time 900 -o - -w '\n__CODE__%{http_code}' \
  -H "Authorization: Bearer $SECRET" "$URL" 2>&1)
CODE=${BODY##*__CODE__}
BODY=${BODY%$'\n'__CODE__*}

# Never let the secret reach the log, whatever the route echoes back.
BODY=${BODY//$SECRET/[redacted]}
log "HTTP $CODE ${BODY:0:800}"
case "$CODE" in 200|204) exit 0;; *) exit 1;; esac
