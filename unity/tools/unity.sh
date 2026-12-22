#!/bin/bash
# unity.sh setup | build | run [args]   — drive the Unity editor and the built player from the shell
U="/c/Program Files/Unity 6000.7.1f1/Editor/Unity.exe"
P="$(cd "$(dirname "$0")/.." && pwd)"; PW="$(cygpath -w "$P")"
case "$1" in
  setup|build)
    M=$([ "$1" = setup ] && echo Run || echo Build)
    "$U" -batchmode -nographics -quit -projectPath "$PW" -executeMethod BoardLab.EditorTools.Setup.$M -logFile "$PW\\Logs\\$1.log"; code=$?
    grep -n "error CS\|SETUP\|BUILD\|Exception\|rror:" "$P/Logs/$1.log" | grep -v "Licensing\|Importing\|ErrorMitigation\|FallbackError" | head -${LINES_MAX:-40}
    echo "exit $code";;
  run) shift; "$P/Build/BoardLab.exe" "$@";;
esac
