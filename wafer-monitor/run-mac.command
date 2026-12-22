#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
clang -dynamiclib -O2 src/core.c -lsqlite3 -o "$DIR/libwafercore.dylib"
python3 preview_mac.py "$DIR/libwafercore.dylib" "$@"
