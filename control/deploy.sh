#!/usr/bin/env bash
# Puts Scudo on its own Sprite, at a link only the Fly organization's admins can open.
#   SPRITES_TOKEN=... control/deploy.sh [sprite-name]
# The first run makes a limited token for the Sprite. Later runs only update the code.
set -euo pipefail
NAME="${1:-scudo}"; API="${SPRITES_API:-https://api.sprites.dev/v1}"; DAYS="${SCUDO_TOKEN_DAYS:-12}"
cd "$(dirname "$0")/.."
umask 077; TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# The credential is passed in a file, so that it never shows up in a process list.
{ echo 'header = "Sprites-Api-Version: 2026-12-01"'
  [ -z "${SPRITES_TOKEN:-}" ] || echo "header = \"Authorization: Bearer $SPRITES_TOKEN\""; } > "$TMP/curl"
call() { local m="$1" p="$2"; shift 2; curl -sS --fail-with-body -m 120 -K "$TMP/curl" -X "$m" "$API$p" "$@"; }
json() { call "$1" "$2" -H 'Content-Type: application/json' -d "$3"; }
put() { call PUT "/sprites/$NAME/fs/write?path=$1&mode=$2" -H 'Content-Type: application/octet-stream' --data-binary "@$3" >/dev/null; }

# Runs a command as root, and fails if it fails: the API answers 200 either way.
run() {
  python3 -I -c 'import json,sys; print(json.dumps({"argv":["/bin/bash","-c",sys.argv[1]],"user":"root","timeout_ms":60000}))' "$1" > "$TMP/cmd"
  call POST "/sprites/$NAME/exec" -H 'Content-Type: application/json' -d "@$TMP/cmd" | python3 -I -c '
import json, sys
last = [json.loads(l) for l in sys.stdin if l.strip()][-1]
sys.stdout.write(last.get("stdout", "")); sys.stderr.write(last.get("stderr", ""))
sys.exit(0 if last.get("exit_status") == 0 else 1)'
}

if ! call GET "/sprites/$NAME" >/dev/null 2>&1; then
  echo "Creating the Sprite $NAME"
  json POST /sprites "{\"name\":\"$NAME\",\"url_settings\":{\"auth\":\"sprite\"}}" >/dev/null
fi

if ! run 'test -s /etc/scudo/token' 2>/dev/null; then
  echo "Making a token that only reaches scudo-chamber-* Sprites, for $DAYS days"
  json POST /tokens "{\"description\":\"scudo host\",\"ttl\":$((DAYS * 86400)),\"name_prefix\":\"scudo-chamber-\",\"sprites\":{\"*\":[\"read\",\"create\",\"exec\",\"fs\",\"update\",\"destroy\"]}}" > "$TMP/minted"
  python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); open(sys.argv[2],"w").write(d["token"]); print("Token id", d["id"], "expires", d["expires_at"])' "$TMP/minted" "$TMP/token"
  run 'install -d -m 700 /etc/scudo'
  put /etc/scudo/token 0600 "$TMP/token"
fi

echo "Uploading the code"
tar czf "$TMP/app.tgz" chamber control fixtures web package.json
put /tmp/app.tgz 0600 "$TMP/app.tgz"
run 'rm -rf /opt/scudo && mkdir -p /opt/scudo && tar xzf /tmp/app.tgz -C /opt/scudo --no-same-owner && chmod -R a+rX /opt/scudo && chmod 755 /opt/scudo/control/start.sh && rm /tmp/app.tgz && install -d -m 700 -o sprite -g sprite /var/lib/scudo && chown root:root /etc/scudo/token && chmod 600 /etc/scudo/token'
json PUT "/sprites/$NAME/services/http" '{"description":"Scudo web page","endpoint":{"port":8080,"protocol":"http"},"restart":"always","process":{"argv":["sudo","-n","/opt/scudo/control/start.sh"]}}' >/dev/null
call POST "/sprites/$NAME/services/http/restart" >/dev/null || true

# Connectors are granted by label, never by name: a "scudo" prefix would also match the
# scudo-chamber-* Sprites that run strangers' code. Those cannot be given a label by the host's token.
json PUT "/sprites/$NAME" '{"labels":["scudo-host"]}' >/dev/null
call GET /oauth/connections | python3 -I -c 'import json,sys; [print(c["id"]) for c in json.load(sys.stdin)["connections"] if c.get("provider") == "box"]' > "$TMP/box"
while read -r id; do
  json PUT "/oauth/connections/$id" '{"access_policy":{"allow_all":false,"name_prefix":null,"sprite_labels":["scudo-host"],"allowed_endpoints":["/2.0/folders","/2.0/folders/*","/2.0/files/*","/api/2.0/files/content"]}}' >/dev/null
  echo "Box connection $id is open to $NAME only"
done < "$TMP/box"
json PUT "/sprites/$NAME/automations/box" '{"when":{"type":"cron","expression":"*/30 * * * *","timezone":"Etc/UTC"},"action":{"type":"exec","argv":["/usr/bin/curl","-s","-m","1500","--retry","5","--retry-connrefused","-X","POST","http://localhost:8080/api/box"],"after":"sleep_if_woken","timeout":1560}}' >/dev/null

for _ in $(seq 15); do
  if run 'curl -sf -m 3 localhost:8080/api/health' >/dev/null 2>&1; then
    call GET "/sprites/$NAME" | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print("Running at", d.get("url"), "access:", json.dumps(d.get("url_settings")))'
    exit 0
  fi
  sleep 1
done
echo "Scudo did not start. Its log:" >&2
call GET "/sprites/$NAME/services/http/logs" | tail -c 1500 >&2
exit 1
