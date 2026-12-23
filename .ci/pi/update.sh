#!/bin/bash
# Puts the newest images on, one service at a time: the new container starts beside the old one, which only goes away
# when the new one is healthy. Run by cron every 5 minutes; does nothing when there is no new image.
set -euo pipefail
cd "$(dirname "$0")"
exec 9>.update.lock
flock -n 9 || exit 0

docker compose pull -q api ssr web 2>/dev/null
for s in api ssr web; do
  want=$(docker image inspect -f '{{.Id}}' "ghcr.io/alexcastrodev/university-$s:latest")
  old=$(docker compose ps -q "$s")
  [ "$(docker inspect -f '{{.Image}}' $old | sort -u)" = "$want" ] && continue

  echo "$(date '+%F %T') $s: new image"
  docker compose up -d --no-deps --no-recreate --scale "$s=$(($(wc -w <<<"$old") + 1))" "$s" 2>/dev/null
  new=$(docker compose ps -q "$s" | grep -vxF "$old")
  for _ in $(seq 60); do
    state=$(docker inspect -f '{{.State.Health.Status}}' "$new")
    [ "$state" = starting ] || break
    sleep 5
  done
  if [ "$state" != healthy ]; then
    echo "$(date '+%F %T') $s: $state, keeping the old one"
    docker logs --tail 20 "$new" 2>&1 || true
    docker rm -f "$new" >/dev/null
    exit 1
  fi
  docker stop $old >/dev/null
  docker rm $old >/dev/null
  echo "$(date '+%F %T') $s: done"
done
docker image prune -f --filter label=org.opencontainers.image.source=https://github.com/alexcastrodev/my-university >/dev/null
