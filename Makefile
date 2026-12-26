.PHONY: help build build-locked refresh-locked swap deps stage stage-data build-id up refresh typegen check deploy verify verify-public version release release-dry
.DEFAULT_GOAL := help

DEMO_DIR := apps/demo
DIST     := $(DEMO_DIR)/dist
STAGE    := $(DEMO_DIR)/dist.staging
STAMP    := node_modules/.brain-web-refresh
# LOCK: build and refresh share $(STAGE), so each runs whole under one lock; a second run waits.
LOCKED    = sh $(DEMO_DIR)/scripts/with-lock.sh $(STAMP)/lock $(MAKE) --no-print-directory
# local.mk (untracked) lets a host point VAULT_DIR at its own vault; it comes first so its value wins.
-include local.mk
VAULT_DIR ?= $(CURDIR)/sample-vault
# app-key: everything but the vault that a built site depends on. Read before a build and kept beside
# the build-id it produced ($(STAMP)/app), so a refresh knows the served app is this tree's.
APP_KEY = { git rev-parse HEAD; git diff HEAD -- . ':!sample-vault'; git ls-files -o --exclude-standard -- . ':!sample-vault' | while read -r f; do echo "$$f"; cat "$$f"; done; echo "$$VAULT_UMAMI_WEBSITE_ID/$$VAULT_HISTORY"; } 2>/dev/null | cksum | tr ' ' -

help: ## Show targets
	@awk 'BEGIN{FS=":.*##"; printf "Targets:\n"} /^[a-zA-Z_-]+:.*##/ {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

build: ## Build the workspace packages + the demo static site against VAULT_DIR (default: the sample-vault/ in this repo; set VAULT_DIR in an untracked local.mk or on the command line to build your own). Writes dist/build-id.txt, the fingerprint 'verify' asserts against. Builds beside dist/ and swaps it in only on success: a failed build leaves the served site as it was.
	@$(LOCKED) build-locked

build-locked:
	@rm -rf $(STAGE)
	@KEY=$$($(APP_KEY)); \
	$(MAKE) --no-print-directory stage || { rm -rf $(STAGE); echo "✗ build failed — $(DIST) left as it was" >&2; exit 1; }; \
	$(MAKE) --no-print-directory swap KEY="$$KEY"

# swap: move $(STAGE) into $(DIST) and record which app (KEY) the result is.
swap:
	@rm -f $(STAMP)/app
	@bash $(DEMO_DIR)/scripts/swap-dist.sh $(STAGE) $(DIST) || { echo "✗ swap failed partway — $(DIST) may mix old and new files; run make build again to finish it" >&2; exit 1; }
	@rm -rf $(STAGE)
	@echo "$(KEY) $$(cat $(DIST)/build-id.txt)" > $(STAMP)/app

# deps: the install and the package build, each skipped when its inputs are unchanged since its last success (stamps in $(STAMP)).
deps:
	@mkdir -p $(STAMP)
	@LOCK=$$({ cat bun.lock package.json; for p in $$(git ls-files '*/package.json'); do cat "$$p"; done; } | cksum); \
	if [ -d node_modules ] && [ "$$LOCK" = "$$(cat $(STAMP)/install 2>/dev/null)" ]; then \
		echo "  bun install skipped: bun.lock unchanged"; \
	else \
		rm -f $(STAMP)/install; \
		bun install --frozen-lockfile && echo "$$LOCK" > $(STAMP)/install; \
	fi
	@PKG=$$({ git rev-parse HEAD:packages HEAD:tsconfig.base.json HEAD:package.json; git diff HEAD -- packages tsconfig.base.json package.json; git ls-files -o --exclude-standard -- packages | while read -r f; do cat "$$f"; done; } 2>/dev/null | cksum); \
	if [ -d packages/basalt-ui-obsidian/dist ] && [ "$$PKG" = "$$(cat $(STAMP)/packages 2>/dev/null)" ]; then \
		echo "  package build skipped: nothing under packages/ changed"; \
	else \
		rm -f $(STAMP)/packages; \
		bun run build && echo "$$PKG" > $(STAMP)/packages; \
	fi

# stage: the full build into $(STAGE).
stage: deps
	@mkdir -p $(STAGE)
	cd $(DEMO_DIR) && VAULT_DIR="$(VAULT_DIR)" bun run build --outDir "$(abspath $(STAGE))"
	@# commit.txt: the git commit this dist/ was built from. version reads it back from the served site.
	@git rev-parse HEAD > $(STAGE)/commit.txt
	@$(MAKE) --no-print-directory build-id

# stage-data: $(DIST) with only the vault's files renewed, into $(STAGE).
stage-data: deps
	cd $(DEMO_DIR) && VAULT_DIR="$(VAULT_DIR)" node scripts/refresh-data.ts "$(abspath $(DIST))" "$(abspath $(STAGE))"
	@$(MAKE) --no-print-directory build-id

# build-id: fingerprint $(STAGE) and print its sizes.
build-id:
	@# The build-id: a hash of vault.json (the vault's content) plus every
	@# emitted JS/CSS asset (the app bundle). verify fetches this file from the
	@# served site and compares it to what is on disk right here.
	@(cat $(STAGE)/vault.json $(STAGE)/assets/*.js $(STAGE)/assets/*.css | md5 2>/dev/null \
		|| cat $(STAGE)/vault.json $(STAGE)/assets/*.js $(STAGE)/assets/*.css | md5sum | cut -d' ' -f1) \
		> $(STAGE)/build-id.txt
	@VAULT_SIZE=$$(wc -c < $(STAGE)/vault.json | tr -d ' '); \
	SEARCH_SIZE=$$(wc -c < $(STAGE)/search-index.json | tr -d ' '); \
	NOTES=$$(bun -e "console.log(JSON.parse(require('fs').readFileSync('$(STAGE)/vault.json','utf8')).notes.length)"); \
	echo "  vault.json        $${VAULT_SIZE} bytes"; \
	echo "  search-index.json $${SEARCH_SIZE} bytes"; \
	echo "  notes              $${NOTES}"

typegen: ## Emit the gitignored artifacts typecheck needs: the package's .d.ts. (The demo's routeTree.gen.ts comes from its own typecheck script, a build against a scratch vault and outDir, so the live apps/demo/dist is untouched.)
	@rm -f $(STAMP)/install $(STAMP)/packages
	bun install --frozen-lockfile
	bun run build

check: typegen ## Run all local validation — typegen, then fmt check + lint + typecheck + tests (bun run pre). Non-zero on failure; writes only gitignored build artifacts (no vault writes, live dist untouched).
	bun run pre

up: ## Build the bundle, then verify the door on 127.0.0.1:7733 serves it. THE entrypoint; safe to re-run any time. Caddy (dotfiles config/Caddyfile) serves dist/ live, so there is nothing to restart.
	$(MAKE) build
	$(MAKE) verify
	@echo "✓ brain-web up — http://127.0.0.1:7733"

deploy: ## Ship to the mini — alias of `up` (build → assert the served bundle). This is the mini's deploy mechanism.
	$(MAKE) up

verify: ## Probe the served site on the loopback URL and assert the served bundle matches the working tree. READ-ONLY; exit 0 = live and matching. `up` calls this after building.
	@printf "  waiting for the door… "
	@LIVE=0; for i in 1 2 3 4 5 6 7 8 9 10; do \
		curl -fsS -o /dev/null http://127.0.0.1:7733/ 2>/dev/null && { LIVE=1; break; } || sleep 1; \
	done; \
	if [ "$$LIVE" = 0 ]; then \
		echo "DOWN"; \
		echo "✗ brain-web is not answering on http://127.0.0.1:7733 — is Caddy's :7733 block up? (dotfiles config/Caddyfile)"; \
		exit 1; \
	fi; \
	echo "ok"
	@# ASSERT, don't nuke — same reasoning as rb's `up` (see rb/Makefile and
	@# dotfiles/rules/makefile-conventions.md "Assert, don't nuke"). There is
	@# no --no-cache / CLEAN=1 escape hatch here on purpose: Caddy reads dist/
	@# off disk per request, so there is no cache to distrust and the only
	@# thing worth proving is that the door is serving the dist/ you think it
	@# is, not a leftover one from a wrong working directory.
	@# Skip gracefully — never fail the whole target — when either side
	@# can't be read.
	@printf "  verifying the served bundle matches the working tree… "
	@HOST=$$(cat $(DIST)/build-id.txt 2>/dev/null); \
	SERVED=$$(curl -fsS http://127.0.0.1:7733/build-id.txt 2>/dev/null); \
	if [ -z "$$HOST" ] || [ -z "$$SERVED" ]; then \
		echo "SKIPPED (could not fingerprint both sides)"; \
	elif [ "$$HOST" = "$$SERVED" ]; then \
		echo "ok ($$HOST)"; \
	else \
		echo "MISMATCH"; \
		echo "✗ the served bundle is NOT what was just built — diagnose, don't rebuild past it."; \
		echo "    working tree: $$HOST"; \
		echo "    served:       $$SERVED"; \
		exit 1; \
	fi

verify-public: ## Probe https://vault.basalt-ui.com/ and assert it serves this commit's build (30 tries, 10 s apart: a new Worker answers a plain 404 for about a minute). READ-ONLY; CI runs it after the Alchemy deploy.
	@WANT=$$(git rev-parse HEAD); GOT=; \
	for i in $$(seq 1 30); do \
		curl -fsS -o /dev/null https://vault.basalt-ui.com/ 2>/dev/null \
			&& GOT=$$(curl -fsS https://vault.basalt-ui.com/commit.txt 2>/dev/null | tr -d '[:space:]') \
			&& [ "$$GOT" = "$$WANT" ] && { echo "✓ vault.basalt-ui.com serves $$WANT"; exit 0; }; \
		sleep 10; \
	done; \
	echo "✗ vault.basalt-ui.com does not serve $$WANT (last commit.txt: $$GOT)" >&2; exit 1

version: ## Print the commit sha the served bundle was built from (one line). READ-ONLY; non-zero when the site does not answer or serves no commit.txt.
	@# The door falls back to index.html (SPA) for a missing file with a 200, so the
	@# body is only a commit if it is exactly a 40-hex sha.
	@SHA=$$(curl -fsS --max-time 5 http://127.0.0.1:7733/commit.txt 2>/dev/null | head -c 64 | tr -d '[:space:]'); \
	if ! printf '%s' "$$SHA" | grep -Eq '^[0-9a-f]{40}$$'; then \
		echo "✗ no commit served at http://127.0.0.1:7733/commit.txt — door down or dist/ built before commit.txt existed (make refresh)" >&2; \
		exit 1; \
	fi; \
	echo "$$SHA"

refresh: ## Renew dist/ only — nothing to restart, since Caddy serves dist/ live. This is what the LaunchAgent calls every 5 minutes when the vault's git HEAD has moved. Rewrites only the vault's files when the app is the one dist/ was built from; anything else is a full build, and it says why.
	@$(LOCKED) refresh-locked

refresh-locked:
	@rm -rf $(STAGE)
	@KEY=$$($(APP_KEY)); \
	if [ "$$(git rev-parse HEAD)" != "$$(cat $(DIST)/commit.txt 2>/dev/null)" ]; then \
		echo "  full build: $(DIST) was not built from this commit"; \
	elif [ "$$KEY $$(cat $(DIST)/build-id.txt 2>/dev/null)" != "$$(cat $(STAMP)/app 2>/dev/null)" ]; then \
		echo "  full build: no record that $(DIST) holds this tree's app"; \
	elif ! $(MAKE) --no-print-directory stage-data; then \
		echo "  full build: the data refresh could not finish (above)"; \
	else \
		echo "  data refresh: only the vault's files changed"; \
		$(MAKE) --no-print-directory swap KEY="$$KEY"; exit $$?; \
	fi; \
	$(MAKE) build-locked

# PKG has no default: a release names its package (docs/release.md).
release-dry: ## Preview the next release of PKG=<package> from origin/master; changes nothing
	@bun install --frozen-lockfile >&2
	@./node_modules/.bin/basalt-release dry "$(PKG)"

release: ## Release PKG=<package>: preview, confirm the version, publish from CI, wait for npm
	@bun install --frozen-lockfile >&2
	@./node_modules/.bin/basalt-release release "$(PKG)"
