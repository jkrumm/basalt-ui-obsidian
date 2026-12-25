# Hosting

## Hosting

A public demo runs at <https://vault.basalt-ui.com>, built from `sample-vault/` and deployed to a Cloudflare Worker through Alchemy (`infra/alchemy.run.ts`) on every push to master that touches the app, the package, the sample vault or `infra/` (`.github/workflows/deploy.yml`). `make verify-public` checks it serves the pushed commit. The private reader on the Mac mini is separate:

`apps/demo` runs as `brain-web`, always-on on the Mac mini — a static site,
not a dev server. Caddy serves `apps/demo/dist` with `file_server` on a loopback
`:7733` listener (the `:7733` block of dotfiles `config/Caddyfile`, which also owns the
cache policy) and fronts it at `<your-local-host>` locally and `<your-tailnet-host>`
over the tailnet. No container or VM sits in between; Caddy is the whole uptime story.

```bash
make up   # build → assert the served bundle matches → http://127.0.0.1:7733
```

Two refresh paths, because code and content change on different clocks. A
code change goes through `make up` — full rebuild, then verify. Vault
content changes every few minutes (`brain-sync`'s 300s pull loop keeps
`~/SourceRoot/brain` current) and only needs `make refresh`: it rewrites
the vault's files in `dist/` and their service-worker revisions, or runs the full build when
`dist/` was not built from this app. It reads the vault `VAULT_DIR` names (an untracked `local.mk` in the
main checkout sets it to that vault; without one the build is the sample vault), live on the next request because Caddy reads `dist/` off
disk per request. A LaunchAgent
(`dotfiles/brain-web/`) makes that automatic — it polls the vault's git HEAD
every 5 minutes and calls `make refresh` only when it moved, so a quiet vault
costs one `git rev-parse` and nothing else.
