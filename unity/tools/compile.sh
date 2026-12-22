#!/bin/bash
# compile.sh — compile the scripts in batch mode and print the distinct errors.
U="/c/Program Files/Unity 6000.7.1f1/Editor/Unity.exe"
P="$(cd "$(dirname "$0")/.." && pwd)"; PW="$(cygpath -w "$P")"
"$U" -batchmode -nographics -quit -projectPath "$PW" -logFile "$PW\\Logs\\compile.log"; code=$?
grep -o "Assets[^:]*([0-9,]*): error [^$]*" "$P/Logs/compile.log" | sort -u | head -${1:-60}
echo "exit $code"
