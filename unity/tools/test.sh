#!/bin/bash
# test.sh <script file> [seconds]  — run a scripted check in the built player and print its TEST lines.
P="$(cd "$(dirname "$0")/.." && pwd)"; log="${1%.*}.log"
timeout ${2:-120} "$P/Build/BoardLab.exe" -screen-width 1600 -screen-height 900 -screen-fullscreen 0 -uiscale 1 -test "$1" -logFile "$log" >/dev/null 2>&1
grep -n "^TEST\|Exception\|NullReference" "$log" | grep -v "d3d12" | cut -c1-600
