#!/bin/bash
# Schedules the five jobs vercel.json used to run. Nothing has run them since
# we left Vercel, which is why meeting reminders never arrive: they ride on the
# daily notifications job.
#
# Times are Qatar (the Mac's clock), converted from the UTC schedules in
# vercel.json: Qatar = UTC + 3.
#
#   supplier-refresh   05:00 daily     Mouser + DigiKey prices and stock
#   delivery-promises  07:00 daily     re-date open orders, email the customers
#   notifications      07:30 daily     drain notification_outbox  <- meeting reminders
#   anonymous-cleanup  08:00 Sundays   stale guest accounts (seeded as dry run)
#   youtube-retire     10:00 daily     retire outdated videos
#
# Re-running this script is safe: each agent is booted out and back in.
# To stop one:  launchctl bootout gui/$(id -u)/com.gestaltung.cron.<name>
set -euo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$HOME/Library/LaunchAgents" "$BASE/logs"

# name|<StartCalendarInterval dict contents>|description
JOBS=(
  "supplier-refresh|<key>Hour</key><integer>5</integer><key>Minute</key><integer>0</integer>|05:00 daily"
  "delivery-promises|<key>Hour</key><integer>7</integer><key>Minute</key><integer>0</integer>|07:00 daily"
  "notifications|<key>Hour</key><integer>7</integer><key>Minute</key><integer>30</integer>|07:30 daily"
  "anonymous-cleanup|<key>Weekday</key><integer>0</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>0</integer>|08:00 Sundays"
  "youtube-retire|<key>Hour</key><integer>10</integer><key>Minute</key><integer>0</integer>|10:00 daily"
)

reload_agent() {
  local label="$1" plist="$2"
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  for _ in $(seq 1 25); do
    launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 || break
    sleep 0.2
  done
  for _ in 1 2 3 4 5; do
    if launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null; then return 0; fi
    sleep 1
  done
  echo "Could not load $label. Try by hand:"
  echo "  launchctl bootstrap gui/$(id -u) $plist"
  return 1
}

for job in "${JOBS[@]}"; do
  NAME="${job%%|*}"
  REST="${job#*|}"
  WHEN="${REST%%|*}"
  DESC="${REST#*|}"
  LABEL="com.gestaltung.cron.$NAME"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

  cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$BASE/live-scripts/cron-job.sh</string>
    <string>$NAME</string>
  </array>
  <key>WorkingDirectory</key><string>$BASE</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key><string>$HOME</string>
    <key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StartCalendarInterval</key>
  <array>
    <dict>$WHEN</dict>
  </array>
  <key>RunAtLoad</key><false/>
  <key>StandardOutPath</key><string>$BASE/logs/cron-$NAME.out.log</string>
  <key>StandardErrorPath</key><string>$BASE/logs/cron-$NAME.err.log</string>
</dict>
</plist>
PL

  plutil -lint "$PLIST" >/dev/null
  reload_agent "$LABEL" "$PLIST"
  printf 'Scheduled: %-20s %s\n' "$NAME" "$DESC"
done

echo
echo "Logs: $BASE/logs/cron-<name>.log — one line per firing."
echo "A missed firing (Mac asleep or off) is simply skipped; launchd runs it at the next slot."
