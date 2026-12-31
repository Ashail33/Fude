#!/bin/bash
# shot.sh N URL: save shot N, its last frame (for the next shot) and a contact strip
cd /tmp/film && curl -sL -o shots/$1.mp4 "$2" || exit 1
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 shots/$1.mp4)
rm -f s$1last.jpg
ffmpeg -loglevel error -y -ss $(python3 -c "print(max(0,$d-0.15))") -i shots/$1.mp4 -frames:v 1 -q:v 2 s$1last.jpg && ffmpeg -loglevel error -y -i shots/$1.mp4 -vf "fps=0.5,scale=320:-1,tile=5x1" -frames:v 1 shots/$1-tiles.png && echo saved $1
