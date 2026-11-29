#!/usr/bin/env bash
# Builds the empty, unhaunted house: folders are rooms, files are objects.
# Usage: scripts/build-house.sh [house-dir]   (default ~/house)
set -euo pipefail
H="${1:-$HOME/house}"
rm -rf "$H"
mkdir -p "$H"/{foyer,parlour,kitchen,library,dining-room,cellar,upstairs/nursery,upstairs/bedroom}

put() { printf '%s\n' "$2" > "$H/$1"; }

put foyer/coat-stand.txt        "A coat stand with one grey coat that nobody claims."
put foyer/umbrella.txt          "A black umbrella, still wet, though it has not rained in weeks."
put foyer/welcome-mat.txt       "A worn mat. The W has rubbed away, so it reads ELCOME."
put parlour/grandfather-clock.txt "A tall clock, stopped at 3:12."
put parlour/piano.txt           "An upright piano. Middle C sticks."
put parlour/portrait.txt        "A portrait of a woman in green. Her eyes are painted looking at the door."
put kitchen/teacup.txt          "A white teacup with a chipped rim."
put kitchen/kettle.txt          "A copper kettle, cold."
put kitchen/bread-knife.txt     "A bread knife in its drawer, where it belongs."
put library/atlas.txt           "An atlas open at a map of a coast that is no longer there."
put library/candle.txt          "A half-burnt candle in a brass holder."
put library/unfinished-letter.txt "Dear —, I meant to tell you about the house before you"
put dining-room/long-table.txt  "A table set for eight. Only one chair is pulled out."
put dining-room/silver-spoon.txt "A silver spoon with the initial W."
put cellar/jar-of-plums.txt     "A jar of plums dated 1931."
put cellar/old-trunk.txt        "A locked trunk. The key is not in the house."
put upstairs/nursery/music-box.txt   "A music box. It plays four notes and stops."
put upstairs/nursery/rocking-horse.txt "A rocking horse with one glass eye."
put upstairs/bedroom/mirror.txt "A mirror, slightly fogged on the inside."
put upstairs/bedroom/quilt.txt  "A patchwork quilt, folded with great care."

echo "Built the house at $H:"
find "$H" -type f | sort
