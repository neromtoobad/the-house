#!/usr/bin/env bash
# Puts The House on a Fly.io Sprite. Run from your laptop after `sprite login`.
#   scripts/deploy.sh            first deploy: create Sprite, build house, service, clean checkpoint
#   scripts/deploy.sh --code     update code only (keeps the haunting and checkpoints)
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="${SPRITE_NAME:-the-house}"
S="sprite"; command -v sprite >/dev/null || S="$HOME/.local/bin/sprite"

ship_code() {
  echo "→ shipping code to $NAME:~/app"
  tar czf - server.js package.json lib public scripts | $S exec -s "$NAME" --stdin -- bash -c 'mkdir -p ~/app && tar xzf - -C ~/app && ls ~/app'
}

reseal() {
  # New clean save: the newest checkpoint with this comment is what an exorcism restores.
  $S exec -s "$NAME" --no-stdin -- bash -lc '
    bash ~/app/scripts/build-house.sh ~/house >/dev/null && rm -rf ~/house/.ghost
    sprite-env services restart house --duration 3s >/dev/null; sleep 3
    bash ~/app/scripts/build-house.sh ~/house >/dev/null
    sprite-env checkpoints create --comment "the house before the haunting" | tail -1'
}

if [ "${1:-}" = "--code" ]; then
  ship_code
  $S exec -s "$NAME" --no-stdin -- sprite-env services restart house --duration 5s
  exit 0
fi
if [ "${1:-}" = "--reseal" ]; then
  ship_code
  reseal
  exit 0
fi

echo "→ creating Sprite $NAME"
$S create "$NAME" 2>&1 | tail -2 || true
ship_code

echo "→ building the house, defining the service, saving the clean checkpoint"
$S exec -s "$NAME" -- bash -lc '
  set -e
  node --version
  bash ~/app/scripts/build-house.sh ~/house
  sprite-env services delete house >/dev/null 2>&1 || true
  sprite-env services create house --cmd node --args "$HOME/app/server.js" --dir "$HOME/app" \
    --env "HOUSE_DIR=$HOME/house,PORT=8080" --http-port 8080 --duration 6s
  sleep 2
  # The clean save must not carry any ghost memory: rebuild the house right before saving.
  bash ~/app/scripts/build-house.sh ~/house >/dev/null
  sprite-env checkpoints create --comment "the house before the haunting"
  sprite-env checkpoints list
'

echo "→ making the URL public"
$S config update -s "$NAME" --url-auth public
$S info -s "$NAME"
