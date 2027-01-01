/** The one note and index fixture: typed against the real model, so a changed field fails `typecheck`. */
import { buildTree } from '../../src/core/tree.js'
import type { VaultIndex, VaultNote } from '../../src/core/types.js'

/** `note('a.md', 'Alpha')`, or the fields that matter; the rest follows from the path. */
export function note(input: string | Partial<VaultNote> = {}, title?: string): VaultNote {
  const fields = typeof input === 'string' ? { path: input } : input
  const path = fields.path ?? 'a.md'
  const basename = path.slice(path.lastIndexOf('/') + 1, -3)
  return {
    path,
    slug: path.slice(0, -3),
    basename,
    title: title ?? basename,
    frontmatter: {},
    body: '',
    headings: [],
    links: [],
    tags: [],
    mtime: 0,
    ...fields,
  }
}

/** An index over `notes`: the real tree, no backlinks or tags, and a resolver that finds nothing. */
export function vaultIndex(
  notes: readonly VaultNote[] = [],
  overrides: Partial<VaultIndex> = {},
): VaultIndex {
  return {
    notes,
    byPath: new Map(notes.map((n) => [n.path, n])),
    bySlug: new Map(notes.map((n) => [n.slug, n])),
    backlinks: new Map(),
    tags: new Map(),
    tree: buildTree(notes),
    bookmarks: [],
    attachments: [],
    bases: new Map(),
    resolve: () => undefined,
    resolveFile: () => undefined,
    ...overrides,
  }
}
