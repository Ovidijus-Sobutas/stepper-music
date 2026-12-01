#!/bin/sh
# Records MIMIC playing songs, one after another (tools/record_audio.ps1 starts and stops each).
# Usage (from the repo folder): sh tools/record_songs.sh <tag> "Song 1" "Song 2" ...
#   -> logs/sound/<song>_<tag>.wav   (spaces in song names become _)
# Environment:
#   PLAYER          the player's address (default: PLAYER_HOST / PLAYER_NAME from .env,
#                   chosen by record_audio.ps1)
#   RECORD_SECONDS  recording length per song (default 18). Not SECONDS: that is the shell's
#                   own run-time counter.
RECORD_SECONDS=${RECORD_SECONDS:-18}
if [ $# -lt 2 ]; then
  echo "usage: sh tools/record_songs.sh <tag> \"Song 1\" [\"Song 2\" ...]" >&2
  exit 1
fi
tag=$1; shift
for song in "$@"; do
  file="logs/sound/$(echo "$song" | tr ' ' '_')_$tag.wav"
  if [ -n "$PLAYER" ]; then
    powershell -ExecutionPolicy Bypass -File tools/record_audio.ps1 -Seconds "$RECORD_SECONDS" -Path "$file" -Song "$song" -Ip "$PLAYER"
  else
    powershell -ExecutionPolicy Bypass -File tools/record_audio.ps1 -Seconds "$RECORD_SECONDS" -Path "$file" -Song "$song"
  fi
  sleep 2
done
