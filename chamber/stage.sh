#!/bin/bash
# PID 1 of one stage. Runs as root for a moment to build the view the untrusted code gets,
# then gives up every privilege for good. The tracer sits outside this PID namespace.
#   stage.sh <root> <home> <work> <settle seconds> <offline 0|1> <cwd> <cmd...>
set -eu
ROOT="$1"; HOME_SRC="$2"; WORK="$3"; SETTLE="$4"; OFFLINE="$5"; CWD="$6"; shift 6

hostname dev-laptop
mount --bind "$ROOT/etc/passwd" /etc/passwd
RESOLV="$ROOT/etc/resolv.conf"
if [ "$OFFLINE" = 1 ]; then mount --bind "$ROOT/etc/hosts" /etc/hosts
else RESOLV="$ROOT/etc/resolv.online"; cat /etc/resolv.conf > "$RESOLV"; chmod 644 "$RESOLV"; fi

# Control sockets here (Sprites API, systemd, D-Bus) would let code act as this machine.
# Hide the folders they live in, not each socket, so new ones are hidden too.
for d in /.sprite /.fly /run /var/run; do
  d="$(readlink -m "$d")"
  if [ -d "$d" ]; then mount -t tmpfs -o mode=755 none "$d"; fi
done
T="$(readlink -m /etc/resolv.conf)" # may point into a folder that was just hidden
mkdir -p "$(dirname "$T")"; [ -e "$T" ] || touch "$T"
mount --bind "$RESOLV" "$T"

mkdir -p "$ROOT/mnt"
mount -t tmpfs none "$ROOT/mnt"
mkdir "$ROOT/mnt/home" "$ROOT/mnt/tmp" "$ROOT/mnt/work"
mount --bind "$HOME_SRC" "$ROOT/mnt/home"
mount --bind "$ROOT/tmp" "$ROOT/mnt/tmp"
mount --bind "$WORK" "$ROOT/mnt/work"
mount -t tmpfs none /home
mkdir /home/dev && mount --move "$ROOT/mnt/home" /home/dev
mount --move "$ROOT/mnt/work" /home/dev/projects
mount --move "$ROOT/mnt/tmp" /tmp
cd "$CWD"
ulimit -c 0 -u 600 -f 4000000

set +e
setpriv --reuid 4242 --regid 4242 --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all -- "$@" </dev/null
code=$?
sleep "$SETTLE" # payloads love to detach and carry on after the script "finishes"
exit $code
