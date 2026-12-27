#!/bin/bash
# Starts the web server on its Sprite. Root reads the token, then the server runs as an ordinary user.
set -eu
SPRITES_TOKEN="$(cat /etc/scudo/token)"
NODE="$(readlink -f /usr/local/share/mise/installs/node/*/bin/node | tail -1)"
export SPRITES_TOKEN SCUDO_DATA=/var/lib/scudo SCUDO_PER_DAY=40 PORT=8080 HOME=/home/sprite
exec setpriv --reuid sprite --regid sprite --init-groups "$NODE" /opt/scudo/control/server.js
