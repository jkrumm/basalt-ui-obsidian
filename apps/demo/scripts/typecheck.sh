#!/bin/sh
# Typecheck the demo. `tsc` reads src/routeTree.gen.ts, which only the router plugin writes (during
# a vite build), so a build runs first: against a throwaway one-note vault — `vaultData()` has no
# default VAULT_DIR on purpose — into a temp outDir, so the live dist/ is untouched.
set -e
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/vault"
printf '# Typegen\n\nA note.\n' > "$tmp/vault/note.md"
VAULT_DIR="$tmp/vault" vite build --logLevel error --outDir "$tmp/dist" --emptyOutDir
tsc --noEmit
