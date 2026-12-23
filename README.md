<!-- prettier-ignore-start -->
<!-- about:start -->
# Basalt Obsidian

Obsidian vaults on the web. Framework-free parser plus React reader components.

[![CI](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/check.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/check.yml) [![Scan](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/security.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-obsidian/actions/workflows/security.yml) [![npm](https://img.shields.io/npm/v/basalt-ui-obsidian)](https://www.npmjs.com/package/basalt-ui-obsidian) [![Licence](https://img.shields.io/github/license/jkrumm/basalt-ui-obsidian)](https://github.com/jkrumm/basalt-ui-obsidian)

[Website](https://vault.basalt-ui.com) · [GitHub](https://github.com/jkrumm/basalt-ui-obsidian)

Built with [Basalt UI](https://basalt-ui.com).
<!-- about:end -->
<!-- prettier-ignore-end -->

One package on npm, `basalt-ui-obsidian`: the React parts at
`.` (peers on `basalt-ui` `^3.37.0`, Base UI and Tailwind 4, no Mantine) and a
framework-free core at `./core`, `./core/remark` and `./core/search` (the parser,
the remark plugins, the MiniSearch index; zero React, zero DOM).

## Packages

- **[`basalt-ui-obsidian`](https://github.com/jkrumm/basalt-ui-obsidian/tree/master/packages/basalt-ui-obsidian)** — both halves of the
  reader. The core parses a vault directory into an index (notes, frontmatter,
  resolved wikilinks, backlinks, tags, folder tree), plus remark plugins for
  Obsidian-flavored syntax and a MiniSearch index. The React components render
  that index through [basalt-ui](https://github.com/jkrumm/basalt-ui): note view,
  recursive nav tree, backlinks, tags, search; they ship no markdown renderer of
  their own and drive basalt-ui's `<Markdown>` through the two seams that
  component already has, `remarkPlugins` and per-element `components`.
- **[`apps/demo`](https://github.com/jkrumm/basalt-ui-obsidian/tree/master/apps/demo)** — an offline-first PWA that reads a vault at
  build time and serves it. `bun run dev` shows the authored
  `sample-vault/` of this repo; point `VAULT_DIR` at your own:

  ```bash
  VAULT_DIR=/path/to/your/vault bun run dev
  ```

  The whole vault is baked in and precached, so it works fully offline once
  installed. There is deliberately no sync engine, no IndexedDB, and no
  incremental revalidation: a typical vault is a few hundred KB of markdown,
  smaller than the app shell that renders it.

## Use it in a host app

```bash
bun add basalt-ui-obsidian basalt-ui react react-dom remark-gfm tailwindcss
```

The React parts read one `VaultIndex` from `VaultProvider`. A browser cannot read a
vault from disk, so a server builds the index and sends it as a bundle:
`toVaultBundle(await readVault(dir))` on the server, `fromVaultBundle(bundle)` in
the app (both bundle functions are in `basalt-ui-obsidian/core/search`).

`VaultNav` (and `VaultTreePanel`) draw basalt-ui's `Tree`, whose rows link through
`BasaltProvider`, not through `renderLink`: pass it `link={routerDefaults().link}` for
client-side navigation.

```tsx
<VaultProvider
  index={index} // the VaultIndex
  hrefFor={(note, anchor) => {
    // `anchor` is the heading's text; the rendered heading's id is its slug
    const id =
      note.headings.find((h) => h.text.toLowerCase() === anchor?.toLowerCase())?.slug ?? anchor
    return `/notes/${encodeSlugPath(note.slug)}${id ? `#${id}` : ''}`
  }}
  renderLink={(href, children) => <Link to={href}>{children}</Link>} // your router
  renderIcon={(name) => icons[name]} // a folder or note's Iconize name
  resolveEmbed={(target, fromPath) => attachmentUrl(target, fromPath)} // ![[image]]
  hrefForFile={(path) => (path.endsWith('.excalidraw') ? `/draw/${path}` : undefined)} // [[file]]
  fetchImage={fetchWithBearer} // optional: (src, fromPath) => Promise<Blob | undefined>
>
  <NoteView note={note} />
  <Backlinks path={note.path} />
</VaultProvider>
```

The host app has to provide two things:

- **Tailwind sources.** Tailwind does not scan `node_modules`, so add
  `@source '../node_modules/basalt-ui-obsidian/dist';` to your CSS entry, with the path relative to that
  file. Without it, the preview popover spans the whole window.
- **A height for the graph.** `VaultGraph` needs a parent with a definite height, such as `height: 70dvh`
  or a fixed-size flex or grid cell. In a plain block parent, the canvas takes its own intrinsic size and
  is cut off.

Only `index` is required. Without `hrefFor` a note is at `/<slug>`, without
`renderLink` a link is a plain `<a>`, without `renderIcon` no icon is drawn, and
without `resolveEmbed` no embed draws as an image, and without `fetchImage` an image draws
straight from its URL. Without `preview` a wikilink is a plain link (see [Hover preview](#hover-preview)).

`fetchImage` is for images the browser's own request cannot authenticate: it gets the image's URL
(`resolveEmbed`'s result for an embed, the `src` of a relative Markdown image) and the note's path,
and returns the bytes as a `Blob`, which the note draws from a blob URL (revoked on unmount). Resolve
`undefined` for a URL that needs no fetch and it draws from its URL; the function decides which URLs
ever see a credential. Keep it stable: a new identity reloads every image.

`<NoteView note={note} header={<Tags />} />` draws the host's own block under the title, above the body.
`footer={<Backlinks path={note.path} />}` draws one after the article, in its column, outside the table of
contents.

`Backlinks` computes its entries from the index and the note bodies. A host whose
index carries no bodies passes them as `given`:
`<Backlinks path={note.path} given={[{ from: 'Areas/a.md', context: '…' }]} />`.
`extractBacklinkContext` from `basalt-ui-obsidian/core` cuts those context lines on
the server.

## Embeds and attachments

`readVault` also lists `index.attachments`: every vault-relative path of a file that is not a note,
sorted (dotfiles, hidden, hard-skipped and ignored folders left out). `index.resolveFile(target, fromPath)`
resolves a name or path suffix to one, by the rules of a wikilink. A link or embed that names no note
(`[[drawing.excalidraw]]`, `![[drawing.excalidraw]]`) gets that path as its `resolvedPath`. Backlinks,
the tree and search stay notes only. The bundle is `version: 3` with `attachments`;
`fromVaultBundle` still reads a version 2 bundle, with none.

An embed of a file that is not a note or an image goes to `renderEmbed`; this package draws no
drawing or PDF viewer, the host does:

```tsx
<VaultProvider
  index={index}
  renderEmbed={({ target, path, fromPath, anchor, size }) =>
    path.endsWith('.excalidraw') ? <DrawingView path={path} size={size} /> : null
  }
/>
```

`size` is the `|300x200` of the embed (`|300` gives a width only), `anchor` the text after `#`. The
embed is inline (a `span`): keep the returned node valid inside a paragraph. Without `renderEmbed` it is
a chip with the file name, a link when `hrefForFile` or `resolveEmbed` returns a URL. `renderEmbed` is not
called inside a link preview, which shows the chip. Keep it stable: a new identity re-renders every note
body. An image embed is drawn from `resolveEmbed`; where that gives no URL, it is a link to
`hrefForFile`'s page, else text.

`graphOf(index, { attachments: ['.excalidraw'] })` gives each attachment of a listed extension that a
note links or embeds a node (`kind: 'attachment'`, the file name as its title) and an edge from every
such note; the default is none.

A plain wikilink to a file that is not a note, such as `[[drawing.excalidraw|Title]]`, links to your
app's page for that file. It is drawn through `renderLink`, with the href from the `VaultProvider` prop
`hrefForFile(path, anchor)`. Without that prop, or where it returns `undefined`, the href is the URL
`resolveEmbed` gives. With neither, the link is plain text.

## Hover preview

`<VaultProvider preview>` opens a linked note's opening text beside its wikilink: after 400 ms of
pointer hover (`preview={{ delay: 250 }}` changes it), or at once on keyboard focus. The link still
navigates, and Escape, blur or leaving the link closes the panel. A touch gets no hover preview. An
anchored link (`[[Note#Heading]]`) previews that section only. The text is the first block of the
note in full, then whole blocks while the text stays within 700 characters; an embed inside it draws its title link
only. Off by default, so a note page does not change until a host turns it on; the demo turns it on.

If your index has no note bodies (the usual server case), feed the hover preview through `preview={{ load }}`:

```tsx
const loadNote = (path: string) => api.noteText(path) // (path) => Promise<string>, your own route

<VaultProvider index={index} preview={{ load: loadNote }} />
```

`load(path)` returns a `Promise<string>` with the file's text, with or without frontmatter. It runs each
time the panel opens, so cache there if reads are costly, and keep it stable because a new identity
re-renders every note body.

## Obsidian syntax

`NoteView` draws these constructs the way Obsidian does. The remark plugins behind them are in
`basalt-ui-obsidian/core/remark`; the helpers (`sliceNote`, `stripComments`, `extractInlineTags`) are in
the core.

| Construct                           | Written as                                                      | Drawn as                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Callout, fold                       | `> [!tip]`, `> [!faq]-`                                         | basalt-ui's `Callout`, closed when folded                                                                      |
| Highlight                           | `==text==`                                                      | `<mark>`                                                                                                       |
| Comment                             | `%%text%%`, also across lines                                   | dropped; kept inside code                                                                                      |
| Tag                                 | `#project/alpha`                                                | a token with `data-tag`; joins `note.tags` and `index.tags`, nested names whole                                |
| Alias                               | `aliases: [Short]` in frontmatter                               | `[[Short]]` resolves to the note, link text as typed                                                           |
| Block reference                     | `text ^id`, `[[Note#^id]]`                                      | the block gets `id="^id"`, the link lands on it                                                                |
| Note embed                          | `![[Note]]`, `![[Note#Heading]]`, `![[Note#^id]]`               | a title link, then the note, the heading's section or the block; two levels deep, a cycle shows its link only  |
| Math                                | `$a^2$`, `$$…$$`                                                | MathML by [temml](https://temml.org), loaded on first use, no stylesheet                                       |
| Properties                          | frontmatter keys                                                | with `showProperties`, a list under the title: every key but `title`, `description`, `date`, `tags`, `aliases` |
| Task, footnote, Mermaid, image size | `- [x]`, `[^1]`, a `mermaid` fence, an image embed with a width | as before                                                                                                      |

An embed of a drawing or a PDF, a tag index page and Dataview results are not drawn
(a `dataview` fence shows its query).

```tsx
<NoteView note={note} showProperties />
```

`showProperties` is off by default, so a page that draws its own properties is unchanged. A note embed is
drawn by an override of `div`, a tag and inline math by one of `span`; a host that passes its own
`components` to `Markdown` keeps those two. `useObsidianMarkdown` also returns the `sanitize` additions
these constructs need.

## The note graph

`graphOf(index, { exclude })` (in `basalt-ui-obsidian/core`) turns the index into nodes and links;
`VaultGraph` draws it on a canvas: dots sized by how many notes they are linked with, coloured by
top folder from basalt-ui's chart tokens and shaped by it too (circle, square, triangle, diamond,
cross; a ring for the vault root), a seeded force layout (`d3-force`) so the same graph is
the same picture, and the layout settles in view unless the reader prefers reduced motion, when it
is done before the first paint. A key under the picture names each folder's mark, and the busiest notes
carry their titles while nothing is pointed at. Hover lifts a note and its neighbours, a click calls `onOpen`, a drag
on a note moves it (the others settle around it; `draggable={false}` makes every drag a pan), a drag on
empty ground pans, the wheel zooms, and Tab reaches a list of the active note's neighbours.

```tsx
const graph = useMemo(() => graphOf(index, { exclude: ['Templates/'] }), [index])

<VaultGraph graph={graph} onOpen={(path) => open(path)} />
<VaultGraph graph={graph} focus={note.path} depth={2} onOpen={open} /> {/* one note's neighbourhood */}
```

More props shape the picture: `depth` (1 to 5) for a local graph, `highlight` (a `Set` of paths; the
others dim, and the label gains `, N highlighted`), `labelZoom` and `labelFade` (titles fade in from
`labelZoom * labelFade` to `labelZoom`; default 0.6), `forces` (`{ center, repel, link }`, each 0 to 1,
0.5 the default layout; a change lays the graph out afresh), `nodeScale` and `linkWidth`.

`filterGraph(graph, { folders, tags })` keeps the notes of the listed top folders that carry a listed
tag or one below it (`a` keeps `a/b`) and the links between them; `findNodes(graph, query)` returns the
paths whose title contains the query. `GraphNode.tags` is optional, so a host that builds nodes itself
keeps compiling.

`GraphControls` is the settings panel as a body to put in a popover or a sheet: a title search, folder
and tag lists, and sliders for depth (with `local`), centre, repel, link distance, node size and link
thickness. `useGraphOptions()` holds its choices per device (`basalt-ui-obsidian:graph-options`;
the search text is kept only for the visit) and `applyGraphOptions` turns them into props of `VaultGraph`:

```tsx
const controls = useGraphOptions()
const applied = useMemo(() => applyGraphOptions(graph, controls.options), [graph, controls.options])

<VaultGraph {...applied} folders={graphFolders(graph)} onOpen={open} />
<GraphControls graph={graph} controls={controls} />
```

Colours are dealt by folder size over the graph `VaultGraph` is given. An app that narrows the graph
(a folder filter) passes `folders={graphFolders(whole)}`, the order of the unfiltered graph, so a
folder keeps its colour when another is switched off.

The graph fills its parent, which needs a definite height (see [Use it in a host app](#use-it-in-a-host-app)). `layoutGraph`, `localGraph` and
`neighboursOf` are in the core too, for a server that wants the positions.

A server imports only `basalt-ui-obsidian/core` (and `/core/remark`, `/core/search`).
It needs none of the React peers; they are all optional.

## Favourites

`VaultProvider` takes an optional `bookmarks` store. Without it the reader is read-only: the bookmarks panel
shows `index.bookmarks` (what Obsidian wrote) and draws no button. With one, `BookmarkToggle` (a star for
`NoteView`'s `header`) adds and removes a note, and every file and folder row of the panel gets a remove button.

```tsx
<VaultProvider index={index} bookmarks={store}>
  <NoteView note={note} header={<BookmarkToggle path={note.path} />} />
  <VaultBookmarksPanel />
</VaultProvider>
```

The store is a port; keep it stable (module-level or memoised):

```ts
type BookmarkStore = {
  read(): readonly VaultBookmark[] // the same array until the list changes
  add(bookmark: VaultBookmark): void | Promise<void>
  remove(match: { path: string } | { query: string }): void | Promise<void>
  subscribe(listener: () => void): () => void // call every listener after a change
}
```

`useBookmarks()` returns `{ items, writable, has(path), toggle(path) }` for a toggle of your own. Two stores a
host can build:

- **Per device.** `localBookmarkStore(index.bookmarks)` keeps the list in `localStorage`, starting from the vault's
  own bookmarks until the first change. The demo does this.
- **A vault file.** On a server that holds the vault, `addBookmark(dir, bookmark)` and `removeBookmark(dir, { path })`
  (`basalt-ui-obsidian/core`) edit `.obsidian/bookmarks.json`, which Obsidian reads back. They edit the raw JSON,
  so unknown keys and entries stay, the file keeps its indent, and the write goes through a temp file and a rename.
  A server store puts them behind its own route and the browser's `BookmarkStore` calls it:

```ts
const listeners = new Set<() => void>()
let list: readonly VaultBookmark[] = index.bookmarks

const store: BookmarkStore = {
  read: () => list,
  add: async (bookmark) => {
    if (list.some((b) => b.type === 'file' && bookmark.type === 'file' && b.path === bookmark.path))
      return
    await fetch('/api/favourites', { method: 'POST', body: JSON.stringify(bookmark) }) // server: addBookmark(dir, bookmark)
    list = [...list, bookmark]
    for (const listener of listeners) listener()
  },
  remove: async (match) => {
    await fetch('/api/favourites', { method: 'DELETE', body: JSON.stringify(match) }) // server: removeBookmark(dir, match)
    list = await (await fetch('/api/favourites')).json()
    for (const listener of listeners) listener()
  },
  subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
}
```

## Tabs

`NoteTabs` draws the open notes as a tab strip with back, forward and "reopen closed tab". Tabs
pin, reorder (drag, or Alt and the arrow keys) and close (their button, Delete, a middle click).
The route stays the host's: give it the path of the note on screen and show the one it asks for.

```tsx
<NoteTabs activePath={note?.path} onOpen={(path) => navigate(hrefForPath(path))} />
```

A route change pushes onto the active tab's own history. A second tab is the host's gesture (a
Cmd or Ctrl click on a link, say): write it to the store, then navigate. The demo does this.

```ts
const store = localTabsStore()
store.write(openNote(store.read(), path, { newTab: true })) // openNote from 'basalt-ui-obsidian/core'
```

Tabs are per device by default (`localTabsStore()`, key `basalt-ui-obsidian:tabs`). A host that keeps
them on its server passes its own `store`: `read` returns the same object until it changes and what
was last written, `write` notifies every subscriber, and the state is loaded before the strip
mounts. `useNoteTabs` gives the same state and actions to a strip of your own.

## Note history

`NoteHistory` (in `basalt-ui-obsidian/core`) is a read-only port over a note's earlier texts. The
package never writes a revision.

```ts
type Revision = { id: string; at: number; subject?: string; author?: string } // at: epoch ms
type NoteHistory = {
  list(path: string): Promise<readonly Revision[]> // newest first
  read(path: string, id: string): Promise<string> // the whole file text at that revision
}
```

`gitNoteHistory(vaultDir)` implements it over the git repository the vault is in (the vault may be a
subfolder): `git log --follow` for the list, so a renamed note keeps its revisions, and `git show` for a
text. It needs `git` on the host, and `read` takes only an id that `list` returns for that path.
`diffLines(before, after)` returns the lines as `same`, `added` or `removed`.

`NoteHistoryPanel` draws the port's revisions with basalt-ui's `RevisionList`. Selecting a revision shows
**Changes** (against the next older revision, with added and removed lines tinted and marked `+` or `-`),
**Against current** (what changed from that revision to the current text) or **Text** (the revision as the
note renders). **Against current** treats the newest revision as the current text, so if you hold unsaved or
uncommitted edits, pass the whole file text as `currentText`. Keep `history` stable: a new identity reads
again.

```tsx
<NoteHistoryPanel path={note.path} history={history} />
<NoteHistoryPanel path={note.path} history={history} onRestore={(id, text) => save(note.path, text)} />
```

Without `onRestore` there is no Restore button. With it, the button is off for the newest revision,
which is what the note holds. The package writes nothing: saving the text is the host's.

A server that exposes history puts `list` and `read` behind its own routes, checks who may read an
older text (it can hold what was since removed) and gives the browser a `NoteHistory` that calls them.
The demo bakes `history.json` (the newest 5 revisions of each note with two or more) only when built
with `VAULT_HISTORY=1`.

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

A public demo runs at <https://vault.basalt-ui.com>, built from `sample-vault/` and deployed to a Cloudflare Worker through Alchemy (`infra/alchemy.run.ts`) on every push to master that touches the app, the package, the sample vault or `infra/` (`.github/workflows/deploy.yml`). `make verify-public` checks it serves the pushed commit. The private reader on the Mac mini is separate:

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
`dist/` rebuild of the vault `VAULT_DIR` names (an untracked `local.mk` in the
main checkout sets it to that vault; without one the build is the sample vault), live on the next request because Caddy reads `dist/` off
disk per request. A LaunchAgent
(`dotfiles/brain-web/`) makes that automatic — it polls the vault's git HEAD
every 5 minutes and calls `make refresh` only when it moved, so a quiet vault
costs one `git rev-parse` and nothing else.

## License

Apache-2.0
