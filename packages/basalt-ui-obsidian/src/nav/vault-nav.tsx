/**
 * VaultNav — `VaultIndex.tree` drawn through basalt-ui's `Tree`, which owns the ARIA tree, the
 * keyboard (arrows, Home, End, type-ahead, Enter, Space), the link rows and the windowing.
 * `AppShell`'s nav is one level deep, and a vault nests arbitrarily deep.
 *
 * What this file owns:
 *
 * - **Folder notes.** A folder containing `{folderName}.md` is itself navigable: the folder-note
 *   child is hidden and the folder row links to it. A folder without one only opens and closes.
 * - **Selection** is derived from `activePath`, never held: a click alone does not move it.
 * - **Expanded folders** persist to `localStorage` under `storageKey`; a new `activePath` REPLACES
 *   them with its ancestors, so a folder opened while reading one note does not stay open forever.
 * - **Links.** `Tree` renders through the `LinkComponent` installed on `BasaltProvider`, not
 *   through `VaultProvider`'s `renderLink`: without `BasaltProvider link` a row is a plain anchor.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { externalHref, inAppHref } from 'basalt-ui'
import type { IconComponent, LinkHref } from 'basalt-ui'
import { Tree } from 'basalt-ui/ui/tree'
import type { VaultNote, VaultTreeNode } from '../core/index.js'
import type { VaultHrefResolver, VaultIconRenderer } from '../context.js'
import { useVault } from '../context.js'
import classes from './vault-nav.module.css'

/** How many frames the active row is waited for before the scroll is given up. */
const SCROLL_FRAMES = 30

export type VaultNavProps = {
  readonly activePath?: string
  /** localStorage key for the persisted expanded-folder set. */
  readonly storageKey?: string
  /** Layout only, on the tree's frame: a height bound makes the tree scroll itself. */
  readonly className?: string
  /** Fires whenever a note row is opened (a plain note, or a folder-note link) — a drawer closes
   * itself on it. Never fires for a chevron toggle (expanding a folder isn't navigating). */
  readonly onNavigate?: () => void
  /** Shows each folder row's recursive note count. Default `false`; `VaultTreePanel` passes
   * `true`. */
  readonly showCounts?: boolean
}

/** The note that makes `node`'s own row navigable — a child note whose basename === the folder's name.
 * Exported for `panels/bookmarks-panel.tsx`, which applies the same folder-note rule to decide
 * whether a `folder`-type bookmark links anywhere — one implementation, so the two can't disagree. */
export function folderNoteOf(node: VaultTreeNode): VaultNote | undefined {
  return node.children?.find((child) => child.kind === 'note' && child.note?.basename === node.name)
    ?.note
}

/** Recursive note count under `node`, folder-notes included (counted once, as a note — not doubled
 * for also making their folder navigable). Exported for `panels/tree-panel.tsx`'s summary strip,
 * which needs the same count `VaultNav`'s own `showCounts` row optionally shows — one
 * implementation, not two that could quietly disagree on what counts as "in" a folder. */
export function countNotes(node: VaultTreeNode): number {
  if (node.kind === 'note') return node.note === undefined ? 0 : 1
  return (node.children ?? []).reduce((sum, child) => sum + countNotes(child), 0)
}

/** Vault-relative folder paths from the root down to (excluding) the note itself. */
function ancestorFolderPaths(path: string): string[] {
  const segments = path.split('/').slice(0, -1)
  const paths: string[] = []
  let current = ''
  for (const segment of segments) {
    current = current === '' ? segment : `${current}/${segment}`
    paths.push(current)
  }
  return paths
}

/** Two lists contain the same paths, order and prior insertion history ignored. */
function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((path) => set.has(path))
}

/** The persisted expanded-folder list: one localStorage key holding a JSON `string[]`, read at first
 * render (no flash of collapsed), written on every change. A blocked or throwing storage keeps the
 * choice in memory for the session. */
function useStoredPaths(
  key: string,
  fallback: readonly string[],
): [readonly string[], (update: (prev: readonly string[]) => readonly string[]) => void] {
  const [value, setValue] = useState<readonly string[]>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw === null) return fallback
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed)
        ? parsed.filter((p): p is string => typeof p === 'string')
        : fallback
    } catch {
      return fallback
    }
  })
  const update = useCallback(
    (fn: (prev: readonly string[]) => readonly string[]) => {
      setValue((prev) => {
        const next = fn(prev)
        if (next === prev) return prev
        try {
          // oxlint-disable-next-line basalt/data-primitive -- a raw JSON list under a consumer-chosen key, outside basalt's `basalt:` storage envelope; existing readers keep their stored paths
          localStorage.setItem(key, JSON.stringify(next))
        } catch {
          // Storage blocked: the choice stays in memory for this session.
        }
        return next
      })
    },
    [key],
  )
  return [value, update]
}

/** One tree row: `id` is the vault-relative path. */
type NavNode = {
  readonly id: string
  readonly label: string
  /** The note this row opens; `undefined` for a folder without a folder note. */
  readonly href: LinkHref | undefined
  readonly folder: boolean
  /** The Iconize name of the node, when it has one. */
  readonly icon: string | undefined
  /** `countNotes` of a folder. */
  readonly count: number | undefined
  /** `undefined` for a note and for a folder with nothing to open. */
  readonly children: readonly NavNode[] | undefined
}

type NavTree = {
  readonly items: readonly NavNode[]
  readonly byId: ReadonlyMap<string, NavNode>
  /** A note's path to the row that stands for it: its own, or its folder's for a folder note. */
  readonly rowIdByNotePath: ReadonlyMap<string, string>
}

/** `hrefFor`'s string as a link prop. A path without its leading slash gets one. */
function toLinkHref(href: string): LinkHref {
  if (/^(?:#|https?:|mailto:|tel:)/i.test(href)) return externalHref(href)
  return inAppHref(href.startsWith('/') ? href : `/${href}`)
}

function buildNavTree(nodes: readonly VaultTreeNode[], hrefFor: VaultHrefResolver): NavTree {
  const byId = new Map<string, NavNode>()
  const rowIdByNotePath = new Map<string, string>()

  const toRows = (list: readonly VaultTreeNode[]): NavNode[] =>
    list.flatMap((node): NavNode[] => {
      if (node.kind === 'note') {
        if (node.note === undefined) return []
        rowIdByNotePath.set(node.note.path, node.path)
        const row: NavNode = {
          id: node.path,
          label: node.note.title,
          href: toLinkHref(hrefFor(node.note)),
          folder: false,
          icon: node.icon,
          count: undefined,
          children: undefined,
        }
        byId.set(row.id, row)
        return [row]
      }
      const folderNote = folderNoteOf(node)
      if (folderNote !== undefined) rowIdByNotePath.set(folderNote.path, node.path)
      const children = toRows(
        (node.children ?? []).filter(
          (child) => folderNote === undefined || child.note?.path !== folderNote.path,
        ),
      )
      const row: NavNode = {
        id: node.path,
        label: node.name,
        href: folderNote === undefined ? undefined : toLinkHref(hrefFor(folderNote)),
        folder: true,
        icon: node.icon,
        count: countNotes(node),
        children: children.length > 0 ? children : undefined,
      }
      byId.set(row.id, row)
      return [row]
    })

  return { items: toRows(nodes), byId, rowIdByNotePath }
}

/** A folder whose only content is its folder note: a leaf to the tree, still a folder to the eye. */
const EmptyFolderIcon: IconComponent = ({ className, size = 16 }) => (
  <svg
    viewBox="0 0 16 16"
    width={size}
    height={size}
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M1.75 4.25c0-.55.45-1 1-1h3.1l1.4 1.5h6c.55 0 1 .45 1 1v6.5c0 .55-.45 1-1 1H2.75c-.55 0-1-.45-1-1z" />
  </svg>
)

/**
 * The consumer's Iconize glyphs as `Tree` icons, one component per name so a row never remounts its
 * glyph. `undefined` for a name the renderer draws nothing for: the tree's own glyph stands in.
 */
function iconResolver(
  renderIcon: VaultIconRenderer | undefined,
): (name: string | undefined) => IconComponent | undefined {
  const cache = new Map<string, IconComponent | undefined>()
  return (name) => {
    if (name === undefined || renderIcon === undefined) return undefined
    if (cache.has(name)) return cache.get(name)
    const content = renderIcon(name)
    const glyph: IconComponent | undefined =
      content === null || content === undefined || content === false
        ? undefined
        : () => (
            <span aria-hidden="true" className={classes.rowIcon}>
              {content}
            </span>
          )
    cache.set(name, glyph)
    return glyph
  }
}

export function VaultNav({
  activePath,
  storageKey = 'basalt-ui-obsidian:vault-nav-expanded',
  className,
  onNavigate,
  showCounts = false,
}: VaultNavProps) {
  const { index, hrefFor, renderIcon } = useVault()
  const rootRef = useRef<HTMLDivElement>(null)

  const { items, byId, rowIdByNotePath } = useMemo(
    () => buildNavTree(index.tree.children ?? [], hrefFor),
    [index.tree, hrefFor],
  )
  const consumerIcon = useMemo(() => iconResolver(renderIcon), [renderIcon])

  const defaultExpanded = useMemo(
    () => (activePath === undefined ? [] : ancestorFolderPaths(activePath)),
    [activePath],
  )
  const [expanded, updateExpanded] = useStoredPaths(storageKey, defaultExpanded)

  // Collapsed-except-active-path: REPLACES the expanded set with the new active note's ancestors.
  // The no-op guard keeps an unchanged set from being written (and re-rendered).
  useEffect(() => {
    if (activePath === undefined) return
    const ancestors = ancestorFolderPaths(activePath)
    updateExpanded((prev) => (sameMembers(prev, ancestors) ? prev : ancestors))
  }, [activePath, updateExpanded])

  const handleExpandedChange = useCallback(
    (next: readonly string[]) => {
      // Only a folder with something to open is worth keeping.
      const folders = next.filter((id) => byId.get(id)?.children !== undefined)
      updateExpanded((prev) => (sameMembers(prev, folders) ? prev : folders))
    },
    [byId, updateExpanded],
  )

  const selectedId = activePath === undefined ? undefined : rowIdByNotePath.get(activePath)
  const selected = useMemo(() => (selectedId === undefined ? [] : [selectedId]), [selectedId])

  // Scroll the active row into view. The windowed list draws its rows some frames after mount, so
  // the row is looked for frame by frame, a few times. `scrollIntoView` is unavailable in some
  // test DOMs, hence the guard.
  useEffect(() => {
    if (activePath === undefined) return
    let frame = 0
    let frames = SCROLL_FRAMES
    const seek = () => {
      const row = rootRef.current?.querySelector<HTMLElement>('[data-tree="item"][data-active]')
      if (row === null || row === undefined) {
        frames -= 1
        if (frames > 0) frame = requestAnimationFrame(seek)
        return
      }
      if (typeof row.scrollIntoView !== 'function') return
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      row.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
    }
    frame = requestAnimationFrame(seek)
    return () => cancelAnimationFrame(frame)
  }, [activePath, expanded])

  return (
    <div ref={rootRef} className={classes.root}>
      <Tree
        label="Vault notes"
        header={false}
        {...(className !== undefined && { className })}
        items={items}
        itemLabel={(row) => row.label}
        itemChildren={(row) => row.children}
        itemHref={(row) => row.href}
        icon={(row, state) =>
          consumerIcon(row.icon) ?? (row.folder && !state.folder ? EmptyFolderIcon : undefined)
        }
        badge={(row) =>
          showCounts && row.count !== undefined
            ? { count: row.count, label: `${row.count} note${row.count === 1 ? '' : 's'}` }
            : undefined
        }
        actions={() => []}
        expanded={expanded}
        onExpandedChange={handleExpandedChange}
        selected={selected}
        {...(selectedId !== undefined && { active: selectedId })}
        onActiveChange={(id) => {
          if (byId.get(id)?.href !== undefined) onNavigate?.()
        }}
      />
    </div>
  )
}
