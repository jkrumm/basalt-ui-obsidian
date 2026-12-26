#!/bin/sh
# Run a command while holding an exclusive lock on a file; a second caller waits for it. `make build`
# and `make refresh` share one staging folder, so only one of them may run at a time. The kernel drops
# the lock when the holder ends, even on kill -9, so a dead run never leaves a stale lock. The lock is
# on fd 9, which the command inherits; flock is Linux (CI), lockf is macOS.
# Usage: with-lock.sh <lock-file> <command>...
set -eu
file=$1
shift
mkdir -p "$(dirname "$file")"
exec 9>>"$file"
if command -v flock >/dev/null; then
  flock -n 9 || { echo "  waiting for another build or refresh to finish"; flock 9; }
else
  lockf -s -t 0 9 || { echo "  waiting for another build or refresh to finish"; lockf 9; }
fi
exec "$@"
