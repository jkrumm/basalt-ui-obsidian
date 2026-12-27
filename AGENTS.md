# basalt-ui-obsidian — Agent Instructions

## Design system — read DESIGN.md

Read `DESIGN.md` before any UI work — it records this app's deltas on top of the shipped
basalt-ui doctrine. The doctrine itself is the six `basalt-*` rules in `.claude/rules/`.

The basalt-ui managed block (stack, precedence, local-bin rule) sits at the end of this file;
`basalt-ui sync` owns it and CI gates it with `sync --check`. Never hand-edit it.

## Validate

`make check` runs `make typegen`, then `bun run pre`: `fmt:check` (`bun fmt`), `lint:basalt` (`bun lint`
plus `basalt-ui lint`, `doctor` and `sync --check` from the local bin; after a `basalt-ui` bump run
`./node_modules/.bin/basalt-ui sync`), `typecheck` (`bun check` per workspace, then over tests and scripts with `tsconfig.tests.json`) and
`test` (`bun test`). It writes no vault, and exits non-zero on the first
failure. Not covered: `make build` (writes `apps/demo/dist/`) and `make verify` (asserts the served
bundle); neither is validation.

**`make typegen`** emits the gitignored artifacts `typecheck` needs — the package's `.d.ts`
(`bun run build`). The demo's `typecheck` script (`apps/demo/scripts/typecheck.sh`) emits its own
`src/routeTree.gen.ts` first: a demo build against a throwaway one-note vault, `--outDir` in a temp
dir, so the live `apps/demo/dist/` is untouched. `make typegen` runs `bun install --frozen-lockfile`
first, so `make check` is green from a fresh checkout or worktree with no manual steps. Without it `typecheck` reports `TS2307` on `basalt-ui-obsidian` /
`basalt-ui-obsidian/core` and `TS2345` on route paths. `.github/workflows/check.yml` does the same inline.

`factory slot run -- make check` may run on a step host (`steps.check` in `project.yaml`) and copies nothing back: run
`make typegen` before a focused local typecheck.

**basalt-ui reference:** `./node_modules/.bin/basalt-ui docs <Name>` prints a part's page and
`basalt-ui parts --json` lists every part; the installed `llms.txt` is `node_modules/basalt-ui/llms.txt`.

## Release

The npm package ships by `make release PKG=basalt-ui-obsidian`, never by a merge: [docs/release.md](docs/release.md).
A user-visible change of the package adds a changie fragment (`bunx changie new --projects basalt-ui-obsidian`).

## Deploy

`make deploy` is an alias of `make up`: build the workspace + demo site, then `make verify` before
printing the URL. This is the deploy mechanism on the mini. There is no container: Caddy's host-less
`:7733` block (dotfiles `config/Caddyfile`) serves `apps/demo/dist` with `file_server`, reading it off
disk per request, so a build is live on the next request and nothing restarts. `make refresh` is the
content-only path — it renews `apps/demo/dist` from `VAULT_DIR` beside the served folder and swaps it in only on success. `make build` and `make refresh` run one at a time (`apps/demo/scripts/with-lock.sh`): a second run waits. When `dist/` holds this tree's app (commit and build stamp) `apps/demo/scripts/refresh-data.ts` rewrites only the vault's files, their revisions in `sw.js` and `build-id.txt`; on any doubt it prints the reason and runs the full build. `VAULT_DIR` is what an untracked `local.mk` in the main checkout sets to the private vault (the default is the repo's `sample-vault/`); the `com.jkrumm.brain-web-refresh`
LaunchAgent runs it every 5 minutes when the vault's git HEAD moves. There is no rollback step:
reverting means rebuilding the previous revision and running `make refresh`.

The public demo, `https://vault.basalt-ui.com` (the reader over `sample-vault/`), is a separate path: a
Cloudflare Worker through Alchemy (`infra/alchemy.run.ts`), deployed by `.github/workflows/deploy.yml` on a
push to master that touches the app, the package, the sample vault or `infra/`, and proved by
`make verify-public`. Only that workflow sets `VAULT_UMAMI_WEBSITE_ID`, which puts the Umami tracker into
`index.html`; never set it for a build over a private vault (it would count note paths and titles).
The factory's `deploy` and `verify` stay the dev host's.

## Verify & Monitor

- **Health URL:** `http://127.0.0.1:7733/` (loopback only; Caddy fronts it externally). `make verify`
  probes it and compares the served `http://127.0.0.1:7733/build-id.txt` against the working tree's
  `apps/demo/dist/build-id.txt` — an md5 of `vault.json` plus every emitted JS/CSS asset.
- **Deployed version:** `make version` prints the commit sha the served bundle was built from, read
  from `http://127.0.0.1:7733/commit.txt` (`make build` writes `dist/commit.txt` from `git rev-parse HEAD`).
  It exits non-zero unless the body is a 40-hex sha — the door answers a missing file with the SPA
  `index.html` and a 200. `project.yaml` (`deploy.mode make`, target `mini`, `verify: make verify`)
  is how the factory ships this repo.
- **Kuma monitor:** `none` — `~/SourceRoot/homelab/uptime-kuma/monitors.yaml` has no brain-web
  monitor. The nearest entries are `Brain Sync - Push` and `Brain Backup - Push`, which watch the
  vault's git sync/backup, not this reader.
- **OTel `service.name`:** `none` — the app ships no OpenTelemetry instrumentation; there is no
  `service.name` to route a signal by.

## Gotchas

- **No container, no `docker-compose.yml`, no `nginx.conf`** — retired 2026-11-14 when Caddy took
  over `:7733`. Don't reintroduce one: it would fight Caddy for the port. Door logs are Caddy's,
  not this repo's.
- `src/core` is the UI-free half of the package: it imports no React, no basalt-ui and nothing outside
  `src/core`, and `tests/core/boundary.test.ts` enforces it. A new dependency the core needs goes in
  `dependencies` (it is the list the test allows), never in `peerDependencies`.
- Inside `waitFor`, assert a boolean or a number, never a DOM node or list: every failed retry formats what it was
  given, and on CI's Bun 1.4.3 one element with its React fiber was 560 MB and 6 s, which timed the test out.
- `make verify`'s `MISMATCH` means the door is serving a different `dist/` than this tree's (wrong
  cwd or checkout), not staleness to rebuild past. `SKIPPED` means one side could not be read (e.g. no
  `build-id.txt` yet) — it is not a pass; don't treat it as one.
- The cache policy lives in the `:7733` block of dotfiles `config/Caddyfile`: `/`, `index.html`,
  `vault.json`, `search-index.json` and `sw.js` are `no-cache` on purpose (rewritten in place, or the
  PWA never sees an update); only hashed `/assets/` are immutable on the door. The public
  Worker's `apps/demo/public/_headers` does not make `/assets/` immutable (a rollout can answer a missing file with
  the app's HTML at 200), so the two policies differ there; change the door in `config/Caddyfile`, and the Worker in `_headers`.

<!-- basalt:begin 3.60.0 -->

## basalt-ui (managed — do not hand-edit)

Refreshed by `basalt-ui sync`, profile `app`. Edit `DESIGN.md`, not this block.

**Precedence** (highest wins): `DESIGN.md` > the `basalt-*` rules > the `basalt-*` skills > any other advice. Restraint over a bold aesthetic on app screens; on a path under `marketing` in `.basalt/manifest.json` the order is DESIGN.md, then the owner's verdicts, then the `basalt-*` rules.

**Installed:** the `basalt-*` rules in `.claude/rules/` (Claude Code loads each by its paths; any other agent reads the one whose paths match before it edits); skills `/basalt-design`, `/basalt-charts`, `/basalt-app` in `.claude/skills/` (Claude Code); the `basalt-design-reviewer` subagent.

A command's result is a `notify` toast, never a line in the page flow; one that must stay is inline. Action buttons take an icon (`lucide-react`).

**Run the local bin** (`./node_modules/.bin/basalt-ui`; in a workspace the app package's), never `bunx`, `init` included. `.basalt/hook.mjs` lints each edit in Claude Code as it is written and refuses an edit of a managed file. `bun run check` is the gate.

**A defect in basalt-ui:** send it with a minimal reproduction (file, command, output) to the tracker in `bugs.url` of `node_modules/basalt-ui/package.json`. Never patch it locally: no edit under `node_modules`, no local copy of a part, and a waiver only where the `basalt-*ui` rule allows one.

<!-- basalt:end -->
