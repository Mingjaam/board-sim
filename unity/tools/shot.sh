#!/bin/bash
# shot.sh <out.png> [view] [seconds] [extra player args]  — run the built player, take one screenshot, quit.
P="$(cd "$(dirname "$0")/.." && pwd)"
out="$1"; view="${2:-}"; sec="${3:-20}"; shift 3 2>/dev/null
rm -f "$out"
args=(-screen-width 1600 -screen-height 900 -screen-fullscreen 0 -uiscale 1 -clean -shot "$out" -shotAfter "$sec" -logFile "${out%.png}.log")
[ -n "$view" ] && args+=(-view "$view")
timeout $((sec + 40)) "$P/Build/BoardLab.exe" "${args[@]}" "$@" >/dev/null 2>&1
grep -n "Exception\|NullReference\|Error" "${out%.png}.log" | grep -v "d3d12: failed to query" | head -12
ls -la "$out" 2>/dev/null | awk '{print $5, $9}'
