#!/bin/bash
# Schedules the daily website report: once a day at 06:40 (Qatar time, this
# Mac's clock), launchd runs daily-report.sh, which saves the day's numbers to
# logs/daily-report/. The daily analysis in the Claude app reads that file at
# 07:00. Run this file once; run it again after changing the time below.
set -euo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.gestaltung.daily-report"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents" "$BASE/logs"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$BASE/live-scripts/daily-report.sh</string>
  </array>
  <key>WorkingDirectory</key><string>$BASE</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key><string>$HOME</string>
    <key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>40</integer></dict>
  <key>RunAtLoad</key><false/>
  <key>StandardOutPath</key><string>$BASE/logs/daily-report.out.log</string>
  <key>StandardErrorPath</key><string>$BASE/logs/daily-report.err.log</string>
</dict>
</plist>
PL

plutil -lint "$PLIST" >/dev/null

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
sleep 1
if ! launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null; then
  echo "Could not load $LABEL. Try by hand:"
  echo "  launchctl bootstrap gui/$(id -u) $PLIST"
  exit 1
fi

echo "Scheduled: $LABEL every day at 06:40. First file now:"
/bin/bash "$BASE/live-scripts/daily-report.sh" && ls -l "$BASE/logs/daily-report" | tail -2
