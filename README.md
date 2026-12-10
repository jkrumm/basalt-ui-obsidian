# basalt-ui-obsidian

Read an Obsidian vault on the web. A framework-free parser plus a React
reader built on [basalt-ui](https://github.com/jkrumm/basalt-ui).

Status: **v0, unreleased.** One package, `basalt-ui-obsidian`: the React parts at
`.` (peers on `basalt-ui` `^3.0.0`, Base UI and Tailwind 4, no Mantine) and a
framework-free core at `./core`, `./core/remark` and `./core/search` (the parser,
the remark plugins, the MiniSearch index; zero React, zero DOM). Nothing outside
this repo consumes it yet.

## Packages

- **[`basalt-ui-obsidian`](packages/basalt-ui-obsidian)** — both halves of the
  reader. The core parses a vault directory into an index (notes, frontmatter,
  resolved wikilinks, backlinks, tags, folder tree), plus remark plugins for
  Obsidian-flavored syntax and a MiniSearch index. The React components render
  that index through [basalt-ui](https://github.com/jkrumm/basalt-ui): note view,
  recursive nav tree, backlinks, tags, search; they ship no markdown renderer of
  their own and drive basalt-ui's `<Markdown>` through the two seams that
  component already has, `remarkPlugins` and per-element `components`.
- **[`apps/demo`](apps/demo)** — an offline-first PWA that reads a vault at
  build time and serves it. Point it at your own:

  ```bash
  VAULT_DIR=/path/to/your/vault bun run dev
  ```

  The whole vault is baked in and precached, so it works fully offline once
  installed. There is deliberately no sync engine, no IndexedDB, and no
  incremental revalidation: a typical vault is a few hundred KB of markdown,
  smaller than the app shell that renders it.

## Design

Obsidian's markdown dialect has no complete, maintained npm implementation. The
packages that exist cover one slice each, and several are pinned to a
pre-unified-v11 micromark. So the syntax plugins here are first-party: a
wikilink parser, an image-size-hint parser, and a callout parser, each about as
long as the wrapper a dependency would need anyway.

Link resolution mirrors Obsidian's own: match by basename, or by path suffix
when the target is path-qualified; compare case-insensitively and NFC-normalized
so vaults written on macOS resolve; break ties toward the same folder, then the
shortest path.

## Development

```bash
bun install
bun run pre     # fmt:check + lint + typecheck + test
bun test
```

The acceptance test runs against a real vault when you point it at one:

```bash
OBSIDIAN_VAULT_FIXTURE=/path/to/vault bun test
```

## Hosting

`apps/demo` runs as `brain-web`, always-on on the Mac mini — a static site,
not a dev server. Caddy serves `apps/demo/dist` with `file_server` on a loopback
`:7733` listener (the `:7733` block of dotfiles `config/Caddyfile`, which also owns the
cache policy) and fronts it at `brain.test` locally and `https://brain.mini.jkrumm.com`
over the tailnet. No container or VM sits in between; Caddy is the whole uptime story.

```bash
make up   # build → assert the served bundle matches → http://127.0.0.1:7733
```

Two refresh paths, because code and content change on different clocks. A
code change goes through `make up` — full rebuild, then verify. Vault
content changes every few minutes (`brain-sync`'s 300s pull loop keeps
`~/SourceRoot/brain` current) and only needs `make refresh`: a plain
`dist/` rebuild, live on the next request because Caddy reads `dist/` off
disk per request. A LaunchAgent
(`dotfiles/brain-web/`) makes that automatic — it polls the vault's git HEAD
every 5 minutes and calls `make refresh` only when it moved, so a quiet vault
costs one `git rev-parse` and nothing else.

## License

Apache-2.0
