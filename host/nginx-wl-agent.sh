#!/usr/bin/env bash
# Host-side agent: reads commands from a FIFO and runs only "nginx -t" / reload.
set -u

DIR=/run/nginx-wl
GROUP=nginxwl
CMD="$DIR/cmd"
RES="$DIR/results"

install -d -m 750  -o root -g "$GROUP" "$DIR"
install -d -m 2770 -o root -g "$GROUP" "$RES"
rm -f "$CMD"
mkfifo -m 620 "$CMD"
chown root:"$GROUP" "$CMD"

# Keep the FIFO open read-write: no EOF between commands, and the container's
# O_NONBLOCK open does not fail with ENXIO while the agent is running
exec 3<>"$CMD"

while read -r -u 3 id action; do
  # Only accept safe request IDs
  [[ "$id" =~ ^[A-Za-z0-9-]{1,64}$ ]] || continue

  case "$action" in
    test)
      out=$(nginx -t 2>&1); rc=$?
      ;;
    reload)
      out=$(nginx -t 2>&1); rc=$?
      if [ "$rc" -eq 0 ]; then
        out+=$'\n'"$(nginx -s reload 2>&1)"; rc=$?
        [ "$rc" -eq 0 ] && out+=$'\n'"reload OK"
      fi
      ;;
    *)
      # Ignore any unknown command
      continue
      ;;
  esac

  tmp="$RES/.$id.tmp"
  printf '%s\n%s\n' "$rc" "$out" > "$tmp"
  chgrp "$GROUP" "$tmp"
  chmod 660 "$tmp"
  # rename is atomic, so the container never reads a half-written file
  mv -f "$tmp" "$RES/$id"
done
