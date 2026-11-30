#!/usr/bin/env bash
# The part photo inbox, from the Mac side — what Claude runs when the owner
# says "go through the part inbox".
#
#   ./scripts/part-intake.sh list                 what is waiting
#   ./scripts/part-intake.sh pull <dir>           download the undescribed photos
#   ./scripts/part-intake.sh push <draft.json>    upload one draft
#   ./scripts/part-intake.sh drafts               show the drafts already written
#
# It reads the live site's own .env.local for the service-role key, exactly as
# the Mac dashboard does, and prints nothing secret. The photos are in a
# PRIVATE bucket; nothing here makes anything public, and nothing here creates
# a part — that happens only when the owner presses Add in one of the apps.
set -euo pipefail

ENV_FILE="${GESTALTUNG_ENV:-$HOME/Projects/gestaltung-company-webpage/gestaltung-live/.env.local}"
BUCKET="part-intake"

[ -f "$ENV_FILE" ] || { echo "No .env.local at $ENV_FILE" >&2; exit 1; }
set -a; . "$ENV_FILE"; set +a
URL="${NEXT_PUBLIC_SUPABASE_URL:?missing NEXT_PUBLIC_SUPABASE_URL}"
KEY="${SUPABASE_SERVICE_ROLE_KEY:-${SUPABASE_SERVICE_KEY:-}}"
[ -n "$KEY" ] || { echo "No service-role key in $ENV_FILE" >&2; exit 1; }

api() { curl -sS -H "apikey: $KEY" -H "authorization: Bearer $KEY" "$@"; }

list_prefix() {
  api -X POST "$URL/storage/v1/object/list/$BUCKET" \
      -H "content-type: application/json" \
      --data "{\"prefix\":\"$1/\",\"limit\":200,\"sortBy\":{\"column\":\"created_at\",\"order\":\"desc\"}}"
}

case "${1:-list}" in
  list)
    python3 - "$(list_prefix inbox)" "$(list_prefix drafts)" <<'PY'
import json, sys
photos = [f["name"] for f in json.loads(sys.argv[1]) if not f["name"].startswith(".")]
drafts = {f["name"].rsplit(".", 1)[0] for f in json.loads(sys.argv[2]) if f["name"].endswith(".json")}
todo = [p for p in photos if p.rsplit(".", 1)[0] not in drafts]
print(f"{len(photos)} photo(s), {len(drafts)} described, {len(todo)} waiting for Claude")
for p in todo:
    print(f"  todo  inbox/{p}")
for p in photos:
    if p.rsplit(".", 1)[0] in drafts:
        print(f"  done  inbox/{p}")
PY
    ;;

  pull)
    DIR="${2:?usage: part-intake.sh pull <dir>}"
    mkdir -p "$DIR"
    python3 - "$(list_prefix inbox)" "$(list_prefix drafts)" > "$DIR/.todo" <<'PY'
import json, sys
photos = [f["name"] for f in json.loads(sys.argv[1]) if not f["name"].startswith(".")]
drafts = {f["name"].rsplit(".", 1)[0] for f in json.loads(sys.argv[2]) if f["name"].endswith(".json")}
for p in photos:
    if p.rsplit(".", 1)[0] not in drafts:
        print(p)
PY
    while read -r name; do
      [ -n "$name" ] || continue
      api -o "$DIR/$name" "$URL/storage/v1/object/$BUCKET/inbox/$name"
      echo "  $DIR/$name"
    done < "$DIR/.todo"
    rm -f "$DIR/.todo"
    ;;

  push)
    FILE="${2:?usage: part-intake.sh push <draft.json>}"
    python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$FILE"
    NAME="$(basename "$FILE")"
    api -X POST "$URL/storage/v1/object/$BUCKET/drafts/$NAME" \
        -H "content-type: application/json" \
        -H "x-upsert: true" \
        --data-binary "@$FILE"
    echo
    echo "pushed drafts/$NAME"
    ;;

  drafts)
    for name in $(python3 -c "
import json,sys
print(' '.join(f['name'] for f in json.loads(sys.stdin.read()) if f['name'].endswith('.json')))
" <<<"$(list_prefix drafts)"); do
      echo "── drafts/$name"
      api "$URL/storage/v1/object/$BUCKET/drafts/$name" | python3 -m json.tool
    done
    ;;

  *)
    sed -n '2,10p' "$0"
    exit 1
    ;;
esac
