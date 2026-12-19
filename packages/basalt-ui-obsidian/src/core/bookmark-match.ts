/**
 * Which bookmark a `removeBookmark` / `BookmarkStore.remove` call names, and the one rule for it.
 * Node-free, so the vault-file functions (`bookmarks.ts`, `node:fs`) and the browser's per-device
 * store share it and cannot disagree about what a `{ path }` or `{ query }` removes.
 */

/** A `file` or `folder` bookmark by its `path`, a `search` bookmark by its `query`. */
export type BookmarkMatch = { readonly path: string } | { readonly query: string }

/** The fields of a bookmark entry the rule reads: a parsed {@link VaultBookmark} or a raw JSON object. */
export type BookmarkEntryShape = {
  readonly type?: unknown
  readonly path?: unknown
  readonly query?: unknown
}

/** Whether `entry` is a bookmark of `bookmark`'s type and target (its `path` or `query`). */
export function sameBookmarkTarget(
  entry: BookmarkEntryShape,
  bookmark: BookmarkEntryShape,
): boolean {
  if (entry.type !== bookmark.type) return false
  return bookmark.type === 'search' ? entry.query === bookmark.query : entry.path === bookmark.path
}

export function matchesBookmark(entry: BookmarkEntryShape, match: BookmarkMatch): boolean {
  if ('path' in match) {
    return (entry.type === 'file' || entry.type === 'folder') && entry.path === match.path
  }
  return entry.type === 'search' && entry.query === match.query
}
