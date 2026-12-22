#!/bin/sh
# usage: tools/shot-url.sh <url> <out.png> [width height] [budget-ms]
SP="${TEMP:-/tmp}/boardsim-shot-$$"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --hide-scrollbars --no-first-run --user-data-dir="$SP" --window-size=${3:-1500},${4:-900} --virtual-time-budget=${5:-9000} --enable-logging=stderr --v=0 --screenshot="$2" "$1" 2>&1 | grep -i "CONSOLE\|error" | grep -vi "gpu\|dawn\|vulkan\|angle\|ssl\|usb\|bluetooth\|sandbox\|google_apis\|gcm\|fontconfig" | head -20
rm -rf "$SP"
