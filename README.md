<!-- prettier-ignore-start -->
<!-- about:start -->
# Basalt Obsidian

Obsidian vaults on the web. Framework-free parser plus React reader components.

[![CI](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/check.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/check.yml) [![Scan](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/security.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/security.yml) [![npm](https://img.shields.io/npm/v/basalt-ui-obsidian)](https://www.npmjs.com/package/basalt-ui-obsidian) [![Licence](https://img.shields.io/github/license/jkrumm/basalt-ui-obsidian)](https://github.com/jkrumm/basalt-ui-obsidian)

[Website](https://vault.basalt-ui.com) · [GitHub](https://github.com/jkrumm/basalt-ui-obsidian)

Built with [Basalt UI](https://basalt-ui.com).
<!-- about:end -->
<!-- prettier-ignore-end -->

Basalt Obsidian shows an Obsidian vault as a web reader, and you can build that reader into your own app. It shows notes with resolved wikilinks, backlinks, tags, a folder tree, full-text search and a note graph, drawn from React components in the basalt-ui look. A server reads the vault folder into an index, because a browser cannot read a folder itself. The demo at https://vault.basalt-ui.com reads a sample vault and works offline once installed.

![The note view on vault.basalt-ui.com in light (left) and dark (right)](docs/images/reader-light-dark.png)

## Install

```bash
bun add basalt-ui-obsidian basalt-ui react react-dom remark-gfm tailwindcss
```

The React parts peer on `basalt-ui` `^3.61.0`, React 19, `remark-gfm` `^4.0.1` and Tailwind 4. The `./core` entry has no React and no DOM.

## Example

Write the vault to a JSON bundle at build time, then draw one note in the browser:

```ts
// build.ts: run it when the vault changes
import { writeFile } from 'node:fs/promises'
import { readVault } from 'basalt-ui-obsidian/core'
import { toVaultBundle } from 'basalt-ui-obsidian/core/search'

const index = await readVault('./my-vault')
await writeFile('public/vault.json', JSON.stringify(toVaultBundle(index)))
```

```tsx
import { NoteView, VaultProvider } from 'basalt-ui-obsidian'
import { fromVaultBundle } from 'basalt-ui-obsidian/core/search'

const index = fromVaultBundle(await fetch('/vault.json').then((res) => res.json()))
const note = index.notes[0]

export function Reader() {
  return <VaultProvider index={index}>{note && <NoteView note={note} />}</VaultProvider>
}
```

The Tailwind source line and the other host wiring are in [docs/api.md](docs/api.md).

## Documentation

- [API reference](docs/api.md): exports, props, host-app wiring, embeds, bases, the graph, favourites, tabs and note history.
- [Parser design](docs/parser.md): how wikilinks resolve.
- [Hosting](docs/hosting.md): the public demo and running your own reader.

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

The public demo at https://vault.basalt-ui.com is built from this repo's sample-vault/ and deployed to Cloudflare on each push to master that changes the app, the package, the sample vault or infra. `make verify-public` checks that the site serves the pushed commit. docs/hosting.md describes running your own reader.

## License

Apache-2.0
