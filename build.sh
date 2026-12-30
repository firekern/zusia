#!/bin/bash
# Usage: build.sh [output.xpi]
set -euo pipefail

repo="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$repo/zusia.xpi}"
# zip runs from another folder, so a relative path has to be the caller's.
case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
rm -f "$out"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The same tree has to give the same bytes. A zip records mtimes, modes and the
# order files were added in, so a copy is normalised and src/ is left alone.
# DOS timestamps are local time, hence TZ. zip also reads options from ZIPOPT.
export TZ=UTC
unset ZIP ZIPOPT
mkdir "$tmp/tree"
cp -R "$repo/src/." "$tmp/tree"
cd "$tmp/tree"
find . -type d -exec chmod 755 {} +
find . -type f -exec chmod 644 {} +
find . -exec touch -t 198001010000 {} +

if command -v zip >/dev/null; then
	# -X leaves out owner ids and access times.
	find . -mindepth 1 -name ".*" -prune -o -print | LC_ALL=C sort | zip -X "$tmp/zusia.xpi" -@
else
	python3 -I -c '
import os, sys, zipfile
names = []
for root, dirs, files in os.walk("."):
    dirs[:] = [d for d in dirs if not d.startswith(".")]
    names += [os.path.relpath(os.path.join(root, f)) for f in files if not f.startswith(".")]
with zipfile.ZipFile(sys.argv[1], "w") as z:
    for name in sorted(names):
        info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        with open(name, "rb") as f:
            z.writestr(info, f.read())
' "$tmp/zusia.xpi"
fi

mv "$tmp/zusia.xpi" "$out"
echo "Built $(basename "$out")"
