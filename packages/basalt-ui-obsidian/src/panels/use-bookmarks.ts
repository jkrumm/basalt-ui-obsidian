/**
 * `BookmarkStore` — the port behind writable favourites — and `useBookmarks`, the hook every
 * favourites part reads it through.
 *
 * The package never writes a vault itself. A host implements the port over whatever holds its
 * favourites: `addBookmark` / `removeBookmark` from `basalt-ui-obsidian/core` for a vault on disk
 * (`.obsidian/bookmarks.json`, which Obsidian reads back), a request to its own server, or
 * `localBookmarkStore` for a per-device list. `VaultProvider`'s `bookmarks` prop supplies it;
 * without one the reader is read-only and shows `index.bookmarks`.
 */
import { useSyncExternalStore } from 'react'
import { persisted } from 'basalt-ui'
import type { BookmarkMatch, VaultBookmark } from '../core/index.js'
import { useVault } from '../context.js'

/**
 * Where favourites live. `read` returns the current list and the SAME array until it changes
 * (React compares snapshots by identity); a store calls every `subscribe`d listener after each
 * change, including one made elsewhere. `add` and `remove` may be async: the list updates when the
 * store notifies, not when they resolve. Methods are called detached, so they must not rely on `this`.
 */
export type BookmarkStore = {
  read(): readonly VaultBookmark[]
  add(bookmark: VaultBookmark): void | Promise<void>
  remove(match: BookmarkMatch): void | Promise<void>
  subscribe(listener: () => void): () => void
}

export type UseBookmarks = {
  /** The favourites, groups included: the store's list, or `index.bookmarks` without a store. */
  readonly items: readonly VaultBookmark[]
  /** True when `VaultProvider` was given a store, so the reader can add and remove. */
  readonly writable: boolean
  /** Whether a `file` bookmark for `path` is in the list, at any depth. */
  has(path: string): boolean
  /** Removes the bookmark for `path` when there is one, adds it when there is not. A no-op without a store. */
  toggle(path: string): void | Promise<void>
}

const FAVOURITES_KEY = 'basalt-ui-obsidian:favourites'

function noSubscribe(): () => void {
  return () => {}
}

function containsFile(items: readonly VaultBookmark[], path: string): boolean {
  return items.some((item) =>
    item.type === 'group'
      ? containsFile(item.items, path)
      : item.type === 'file' && item.path === path,
  )
}

/**
 * A per-device store: the list lives in one `persisted` key (`basalt-ui-obsidian:favourites`,
 * version 1), so a change reaches every mounted reader and every tab. `seed` (the vault's own
 * bookmarks) is what the list is until the first write; after that the device's list stands alone.
 * The key is defined once: a second call returns a store over the first call's seed.
 */
export function localBookmarkStore(seed: readonly VaultBookmark[]): BookmarkStore {
  const store = persisted<readonly VaultBookmark[]>(FAVOURITES_KEY, { version: 1, initial: seed })
  return {
    read: () => store.get(),
    add: (bookmark) => {
      store.set((current) => [...current, { ctime: Date.now(), ...bookmark }])
    },
    remove: (match) => {
      store.set((current) => without(current, match))
    },
    subscribe: (listener) => store.subscribe(listener),
  }
}

function without(items: readonly VaultBookmark[], match: BookmarkMatch): readonly VaultBookmark[] {
  return items.flatMap((item): VaultBookmark[] => {
    if (item.type === 'group') return [{ ...item, items: without(item.items, match) }]
    if ('path' in match) {
      return (item.type === 'file' || item.type === 'folder') && item.path === match.path
        ? []
        : [item]
    }
    return item.type === 'search' && item.query === match.query ? [] : [item]
  })
}

export function useBookmarks(): UseBookmarks {
  const { index, bookmarks: store } = useVault()
  const items = useSyncExternalStore(
    store === undefined ? noSubscribe : store.subscribe,
    store === undefined ? () => index.bookmarks : store.read,
  )
  return {
    items,
    writable: store !== undefined,
    has: (path) => containsFile(items, path),
    toggle: (path) => {
      if (store === undefined) return
      return containsFile(items, path)
        ? store.remove({ path })
        : store.add({ type: 'file', path, ctime: Date.now() })
    },
  }
}
