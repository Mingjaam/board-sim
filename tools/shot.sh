#!/bin/sh
# usage: tools/shot.sh "<url query after preview.html?>" out.png [width height]
# Renders web/preview.html headlessly and writes a PNG screenshot.
OUT="$2"; W="${3:-1400}"; H="${4:-900}"
SP="${TEMP:-/tmp}/boardsim-shot-$$"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --hide-scrollbars --no-first-run --user-data-dir="$SP" --window-size=$W,$H --virtual-time-budget=8000 --screenshot="$OUT" "http://127.0.0.1:8090/web/preview.html?$1" >/dev/null 2>&1
rm -rf "$SP"
ls -la "$OUT"
