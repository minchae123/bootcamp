#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
clang -Wall -Wextra -O2 src/core.c tests/test_core.c -lsqlite3 -o "$DIR/test-core"
"$DIR/test-core" "$DIR/test.sqlite3" "$DIR/sensor.csv"
python3 - "$DIR" <<'PY'
import csv, sqlite3, sys, pathlib
p = pathlib.Path(sys.argv[1])
with sqlite3.connect(p / 'test.sqlite3') as db:
    assert db.execute('pragma integrity_check').fetchone() == ('ok',)
    assert db.execute('pragma foreign_key_check').fetchall() == []
    assert db.execute('select count(*) from sensor_sample').fetchone() == (1570,)
with (p / 'sensor.csv').open() as f:
    rows = list(csv.DictReader(f))
    assert len(rows) == 1570
    assert sum(int(r['injected']) for r in rows) == 1
print('PASS: SQLite integrity + CSV row count and fault records')
PY
