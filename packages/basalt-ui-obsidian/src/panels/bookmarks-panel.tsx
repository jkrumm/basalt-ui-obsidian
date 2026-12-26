/**
 * `VaultBookmarksPanel` — renders the favourites recursively: `VaultIndex.bookmarks` (Obsidian's own
 * bookmarks pane), or the `VaultProvider` `bookmarks` store's list when the host gave one, in which
 * case every file and folder row also has a remove button.
 * Four bookmark kinds, four treatments — see `VaultBookmarkNode` below for each. A `group` nests
 * arbitrarily; every other kind is a leaf.
 *
 * Collapsed-group state persists in a `persisted` store under `basalt-ui-obsidian:bookmarks-collapsed`,
 * keyed by POSITION (`'0'`, `'0.2'`, `'0.2.1'`, …) rather than by title — two groups can share a
 * title, and an untitled group falls back to `'Group'` entirely, so title is not a stable identity.
 * Position IS stable across reloads of the SAME `bookmarks.json`, which is the only case this needs
 * to survive; a reordered or edited bookmarks.json invalidating some stale collapsed keys is a
 * harmless no-op (an unknown key in the set just never matches a `nodeKey` again).
 */
import type { ReactNode } from 'react'
import type { VaultBookmark, VaultTreeNode } from '../core/index.js'
import { persisted, useControl } from 'basalt-ui'
import { Pressable } from 'basalt-ui/ui/button'
import { useVault } from '../context.js'
import { countNotes, folderNoteOf, parseStoredPaths } from '../nav/vault-nav.js'
import { NoteRow } from './note-list.js'
import classes from './panel.module.css'
import { useBookmarks } from './use-bookmarks.js'

export type VaultBookmarksPanelProps = {
  readonly activePath?: string
  readonly onNavigate?: () => void
  /** A `search`-type bookmark renders only when this is supplied — see `VaultBookmarkNode`. */
  readonly onOpenSearch?: (query: string) => void
}

const STORAGE_KEY = 'basalt-ui-obsidian:bookmarks-collapsed'

/** The collapsed positions, one `persisted` store; `legacy` keeps an earlier version's list readable. */
const collapsedStore = persisted<readonly string[]>(STORAGE_KEY, {
  version: 1,
  initial: [],
  legacy: { key: STORAGE_KEY, parse: parseStoredPaths },
})

/** Walks `root` by folder-path segments to find the `VaultTreeNode` a `folder`-type bookmark points
 * at — `''` (the vault root) resolves to `root` itself. `undefined` means the bookmarked folder no
 * longer exists (renamed or deleted since the bookmark was made). */
function findFolderNode(root: VaultTreeNode, path: string): VaultTreeNode | undefined {
  if (path === '') return root
  let current = root
  for (const segment of path.split('/')) {
    const next = current.children?.find(
      (child) => child.kind === 'folder' && child.name === segment,
    )
    if (next === undefined) return undefined
    current = next
  }
  return current
}

function basenameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

type VaultBookmarkNodeProps = {
  readonly bookmark: VaultBookmark
  readonly nodeKey: string
  readonly collapsed: ReadonlySet<string>
  readonly onToggle: (key: string) => void
  readonly activePath: string | undefined
  readonly onNavigate: (() => void) | undefined
  readonly onOpenSearch: ((query: string) => void) | undefined
  /** Removes a file or folder bookmark; `undefined` when the reader is read-only. */
  readonly onRemove: ((path: string) => void) | undefined
}

function RemoveButton({
  label,
  onRemove,
}: {
  readonly label: string
  readonly onRemove: () => void
}) {
  return (
    <Pressable
      size="none"
      data-favourite-remove=""
      aria-label={`Remove ${label} from favourites`}
      onClick={onRemove}
    >
      <svg
        width={14}
        height={14}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </Pressable>
  )
}

/** A row with its remove button beside it, when the reader can remove. */
function Removable({
  children,
  remove,
}: {
  readonly children: ReactNode
  readonly remove: ReactNode
}) {
  if (remove === null) return children
  return (
    <div className={classes.removable}>
      {children}
      {remove}
    </div>
  )
}

function VaultBookmarkNode({
  bookmark,
  nodeKey,
  collapsed,
  onToggle,
  activePath,
  onNavigate,
  onOpenSearch,
  onRemove,
}: VaultBookmarkNodeProps) {
  const { index } = useVault()
  const removeButton = (path: string, label: string): ReactNode =>
    onRemove === undefined ? null : <RemoveButton label={label} onRemove={() => onRemove(path)} />

  if (bookmark.type === 'group') {
    const isCollapsed = collapsed.has(nodeKey)
    return (
      <div>
        <Pressable
          size="none"
          data-row="button"
          aria-expanded={!isCollapsed}
          onClick={() => onToggle(nodeKey)}
        >
          <span className={`${classes.title} ${classes.groupTitle}`}>
            {bookmark.title ?? 'Group'}
          </span>
        </Pressable>
        {!isCollapsed && (
          // Each level of nesting indents by one step (`.nested`), so a deep bookmark needs no depth math.
          <div className={classes.nested}>
            {bookmark.items.map((child, i) => (
              // `key` is the stable POSITION path (see the module doc): the child's index within `items` is exactly the identity it needs.
              <VaultBookmarkNode
                key={`${nodeKey}.${i}`}
                bookmark={child}
                nodeKey={`${nodeKey}.${i}`}
                collapsed={collapsed}
                onToggle={onToggle}
                activePath={activePath}
                onNavigate={onNavigate}
                onOpenSearch={onOpenSearch}
                onRemove={onRemove}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  if (bookmark.type === 'file') {
    const note = index.byPath.get(bookmark.path)
    if (note === undefined) {
      // Deleted, or excluded by the vault's ignore filters — surfaced, not silently dropped: a
      // bookmark pointing at nothing is information a human deciding whether to clean up bookmarks
      // actually wants to see.
      const label = bookmark.title ?? basenameOf(bookmark.path)
      return (
        <Removable remove={removeButton(bookmark.path, label)}>
          <div className={`${classes.row} ${classes.inert}`}>
            <span className={`${classes.title} ${classes.titleMuted}`}>{label}</span>
            <span className={classes.meta}>missing</span>
          </div>
        </Removable>
      )
    }
    return (
      <Removable remove={removeButton(bookmark.path, bookmark.title ?? note.title)}>
        <div>
          <NoteRow
            note={note}
            active={note.path === activePath}
            {...(onNavigate !== undefined && { onNavigate })}
          />
        </div>
      </Removable>
    )
  }

  if (bookmark.type === 'folder') {
    const node = findFolderNode(index.tree, bookmark.path)
    const count = node === undefined ? 0 : countNotes(node)
    const folderNote = node !== undefined ? folderNoteOf(node) : undefined
    if (folderNote !== undefined) {
      return (
        <Removable remove={removeButton(bookmark.path, bookmark.title ?? folderNote.title)}>
          <div>
            <NoteRow
              note={folderNote}
              active={folderNote.path === activePath}
              meta={count}
              {...(onNavigate !== undefined && { onNavigate })}
            />
          </div>
        </Removable>
      )
    }
    // No folder note — there is no folder route in this package, so the row is informational only.
    const label = bookmark.title ?? basenameOf(bookmark.path)
    return (
      <Removable remove={removeButton(bookmark.path, label)}>
        <div className={`${classes.row} ${classes.inert}`}>
          <span className={classes.title}>{label}</span>
          <span className={classes.meta}>{count}</span>
        </div>
      </Removable>
    )
  }

  // bookmark.type === 'search'
  if (onOpenSearch === undefined) return null
  return (
    <Pressable size="none" data-row="button" onClick={() => onOpenSearch(bookmark.query)}>
      <span className={classes.title}>{bookmark.title ?? bookmark.query}</span>
    </Pressable>
  )
}

export function VaultBookmarksPanel({
  activePath,
  onNavigate,
  onOpenSearch,
}: VaultBookmarksPanelProps) {
  const { items, writable } = useBookmarks()
  const { bookmarks: store } = useVault()
  const [collapsedList] = useControl(collapsedStore)
  const collapsed: ReadonlySet<string> = new Set(collapsedList)

  const toggle = (key: string): void => {
    const next = new Set(collapsed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    collapsedStore.set([...next])
  }

  // A folder bookmark has no toggle (the star is per note), so removal goes to the store by path.
  const onRemove =
    writable && store !== undefined
      ? (path: string) => {
          // A rejected write leaves the row: the store notifies only on success.
          void Promise.resolve(store.remove({ path })).catch((error: unknown) =>
            // oxlint-disable-next-line eslint/no-console -- the package has no toast of its own
            console.error('Favourite not removed', error),
          )
        }
      : undefined

  if (items.length === 0) {
    return (
      <div className={classes.emptyLabel}>
        {writable
          ? 'No favourites yet. Star a note to add it here.'
          : "Bookmarks come from Obsidian's own bookmarks pane."}
      </div>
    )
  }

  return (
    <div>
      {items.map((bookmark, i) => (
        <VaultBookmarkNode
          key={String(i)}
          bookmark={bookmark}
          nodeKey={String(i)}
          collapsed={collapsed}
          onToggle={toggle}
          activePath={activePath}
          onNavigate={onNavigate}
          onOpenSearch={onOpenSearch}
          onRemove={onRemove}
        />
      ))}
    </div>
  )
}
