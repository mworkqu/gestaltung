#!/bin/bash
# Builds GestaltungDashboard.app — a normal double-clickable Mac app.
#
#   ./make-app.sh            build into ./build/
#   ./make-app.sh --install  build, then copy to /Applications
set -euo pipefail
cd "$(dirname "$0")"

APP_NAME="Gestaltung Dashboard"
BUNDLE_ID="com.gestaltung.dashboard"
VERSION="1.0"
OUT="build/${APP_NAME}.app"

echo "→ Compiling (release)…"
swift build -c release

BIN="$(swift build -c release --show-bin-path)/GestaltungDashboard"
[ -f "$BIN" ] || { echo "No binary at $BIN"; exit 1; }

echo "→ Assembling the bundle…"
rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
cp "$BIN" "$OUT/Contents/MacOS/GestaltungDashboard"

cat > "$OUT/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${APP_NAME}</string>
  <key>CFBundleDisplayName</key><string>${APP_NAME}</string>
  <key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string>
  <key>CFBundleExecutable</key><string>GestaltungDashboard</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <!-- The site is served over plain http on loopback; the dashboard probes it. -->
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key><true/>
  </dict>
</dict>
</plist>
PLIST

printf 'APPL????' > "$OUT/Contents/PkgInfo"

echo "→ Signing (ad-hoc, for this Mac)…"
codesign --force --sign - --timestamp=none "$OUT" >/dev/null 2>&1 || \
  echo "   (ad-hoc signing skipped — the app still runs locally)"

echo "✓ Built $OUT"

if [ "${1:-}" = "--install" ]; then
  echo "→ Installing to /Applications…"
  rm -rf "/Applications/${APP_NAME}.app"
  cp -R "$OUT" "/Applications/${APP_NAME}.app"
  # Take the staging copy away again. Two bundles with the same identifier
  # (com.gestaltung.dashboard) both show up in Spotlight and Launchpad, and
  # macOS is free to open either — so after an install the one in
  # /Applications should be the only one on the machine. Without --install the
  # build stays here, which is the point of building without installing.
  rm -rf "$OUT"
  echo "✓ Installed to /Applications (the copy in build/ was removed, so there is only one)."
  echo "  Open it from Launchpad or: open -a \"${APP_NAME}\""
fi
