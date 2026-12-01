#!/bin/sh
# Records MIMIC playing songs, one after another (tools/record_audio.ps1 starts and stops each).
# Usage (from the repo folder): sh tools/record_songs.sh <tag> "Song 1" "Song 2" ...
#   -> logs/sound/<song>_<tag>.wav   (spaces in song names become _)
# Environment: PLAYER (default 192.168.1.177), RECORD_SECONDS (default 18 per song).
# (Not SECONDS: that is the shell's own run-time counter, so it was 0.)
PLAYER=${PLAYER:-192.168.1.177}
RECORD_SECONDS=${RECORD_SECONDS:-18}
tag=$1; shift
for song in "$@"; do
  file="logs/sound/$(echo "$song" | tr ' ' '_')_$tag.wav"
  powershell -ExecutionPolicy Bypass -File tools/record_audio.ps1 -Seconds "$RECORD_SECONDS" -Path "$file" -Song "$song" -Player "$PLAYER"
  sleep 2
done
