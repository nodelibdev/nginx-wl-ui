#!/usr/bin/env bash
# Dev-only agent (macOS/Linux, no root): same FIFO protocol as host/nginx-wl-agent.sh.
# Uses a real "nginx -t" against scripts/dev-nginx.conf when nginx is installed,
# otherwise returns mock results. Set MOCK_FAIL=1 to simulate a failing nginx -t.
set -u

cd "$(dirname "$0")/.."
DEV_DIR="$PWD/dev"
CMD="$DEV_DIR/bridge/cmd"
RES="$DEV_DIR/bridge/results"
CONF="$PWD/scripts/dev-nginx.conf"
PREFIX="$DEV_DIR/nginx/"

mkdir -p "$RES" "$PREFIX"
rm -f "$CMD"
mkfifo "$CMD"

if command -v nginx >/dev/null 2>&1; then
  echo "dev-agent: using $(nginx -v 2>&1)"
else
  echo "dev-agent: nginx not found, using mock results"
fi
echo "dev-agent: listening on $CMD (Ctrl+C to stop)"

nginx_test() {
  if [ "${MOCK_FAIL:-0}" = "1" ]; then
    echo "nginx: [emerg] mock failure (MOCK_FAIL=1)"
    return 1
  fi
  if command -v nginx >/dev/null 2>&1; then
    nginx -t -p "$PREFIX" -c "$CONF" -e stderr 2>&1
  else
    echo "nginx: mock test OK (nginx not installed)"
  fi
}

# Keep the FIFO open read-write so the app's O_NONBLOCK open succeeds
exec 3<>"$CMD"

while read -r -u 3 id action; do
  [[ "$id" =~ ^[A-Za-z0-9-]{1,64}$ ]] || continue

  case "$action" in
    test)
      out=$(nginx_test); rc=$?
      ;;
    reload)
      out=$(nginx_test); rc=$?
      [ "$rc" -eq 0 ] && out+=$'\n'"reload skipped (dev mode)"
      ;;
    *)
      continue
      ;;
  esac

  echo "dev-agent: $action -> rc=$rc"
  tmp="$RES/.$id.tmp"
  printf '%s\n%s\n' "$rc" "$out" > "$tmp"
  mv -f "$tmp" "$RES/$id"
done