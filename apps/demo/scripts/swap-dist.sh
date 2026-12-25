#!/bin/sh
# Move a finished build from the staging folder into the served folder. Every file but index.html
# and sw.js moves first, then sw.js and index.html, so a reader of dist/index.html never finds it
# missing. Files the old build had and the new one lacks are removed last; vite's emptyOutDir did
# that before the swap, when it wrote straight into dist/.
# Usage: swap-dist.sh <staging-dir> <dist-dir>
set -eu
stage=$(cd "$1" && pwd)
[ -f "$stage/index.html" ] && [ -f "$stage/sw.js" ] || { echo "✗ staged build has no index.html or sw.js" >&2; exit 1; }
mkdir -p "$2"
dist=$(cd "$2" && pwd)
list=$(mktemp)
trap 'rm -f "$list"' EXIT
(cd "$stage" && find . -type f) > "$list"
cd "$stage"
for f in $(find . -type f ! -name index.html ! -name sw.js); do
  mkdir -p "$dist/$(dirname "$f")"
  mv "$f" "$dist/$f"
done
mv sw.js "$dist/sw.js"
mv index.html "$dist/index.html"
cd "$dist"
for f in $(find . -type f); do
  grep -qxF "$f" "$list" || rm -f "$f"
done
find . -mindepth 1 -type d -empty -delete
echo "  swapped $stage into $dist"
