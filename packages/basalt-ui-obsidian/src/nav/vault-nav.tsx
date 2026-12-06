/**
 * VaultNav — a real WAI-ARIA tree over `VaultIndex.tree`. `AppShell`'s nav (basalt-ui/shell) is one
 * level deep, rendered as a rail — a vault nests arbitrarily deep, so this component owns its own
 * `role="tree"` widget instead of projecting into the nav declaration.
 *
 * The tree owns its `<li role="treeitem">`s, so every a11y attribute is declarative: `aria-expanded`
 * on a folder with visible children (absent on a note), `aria-selected` on the row `activePath`
 * names (derived every render, never held — a click alone never moves it), `aria-labelledby` on the
 * row's own label (without it a folder's accessible name would be its label PLUS every visible
 * descendant's, since a nested `<li>` is part of its parent's content), and a roving `tabIndex` that
 * follows keyboard focus. `aria-level` is deliberately not stamped: the DOM is REAL nesting
 * (`<li role="treeitem"><ul role="group"><li …`), and per the ARIA tree pattern level is computed
 * implicitly from that structure.
 *
 * `buildTreeNodeData` maps `VaultIndex.tree` once (`useMemo`, keyed on `index.tree`) into a
 * `{ value, label, children }` list, `value` always a vault-relative path, and fills four parallel
 * lookup maps keyed by that same path — `nodesByPath` (the original `VaultTreeNode`), `namesByPath`
 * (display name, for type-ahead), `hasChildrenByPath` (a folder's visible-children flag, for the
 * Enter/Space toggle-if-folder guard) and `selectableValueByPath` (a note's OWN path -> its row's
 * `value` — identity for a plain note, but the FOLDER's path for a folder-note, since that row's
 * `value` is the folder, not the note). A fifth map, `labelIdByPath`, is built in the same memo right
 * after, since it needs `useId()`: ids are assigned by MAP-ITERATION ORDER
 * (`vault-nav-label-${reactId}-${index}`), not derived from the path, because two distinct legal vault
 * paths (`Projects/Notes.md` and `Projects-Notes.md`) can sanitize to the same string, and `reactId`
 * keeps two simultaneously-mounted `VaultNav`s (the desktop sidebar and the mobile drawer) from
 * colliding with each other.
 *
 * Keyboard: one `onKeyDown` on the root (`useTreeKeyboard`) handles ArrowUp/Down/Left/Right, Home,
 * End, Enter, Space and type-ahead, reading `document.activeElement`/`data-value` — `[role="treeitem"]`
 * document order already IS the visible depth-first order, since a collapsed folder's subtree is not
 * in the DOM at all.
 *
 * `expanded` (a `readonly string[]` of folder paths) persists to localStorage under `storageKey`; the
 * ancestors-of-`activePath` effect REPLACES it (not unions into it) on every path change, so a folder
 * opened while reading one note does not stay expanded forever after navigating elsewhere.
 *
 * Folder-note convention: a folder containing `{folderName}.md` (e.g. `Areas/Gaming/Wild Rift/Wild
 * Rift.md`) is itself navigable — the folder-note child is hidden from `children` (the folder row IS
 * that note now) and the row's label links to it. A folder without one stays a plain, non-link label
 * that only toggles. `visibleChildrenOf`/`folderNoteOf` are the one place this rule is expressed, read
 * by both `buildTreeNodeData` and `VaultNavRow` so they can't disagree.
 *
 * Indentation is structural (each level a real nested `[role="group"]` `<ul>` whose border doubles
 * as an indent guide that fades in on hover/focus-within). The icon slot (`RowIcon`) ALWAYS renders
 * something: the consumer's Iconize-mapped icon (`node.icon` + `renderIcon`) when both are present,
 * else a small built-in inline-SVG fallback so a row is never a blank gutter. The chevron
 * (`RowChevron`) draws its own inline SVG by default; `renderChevron` (`context.tsx`) swaps in a real
 * icon-library glyph.
 *
 * The `renderLink` seam: `VaultLinkRenderer` is only `(href, children) => ReactNode`, so it hands back
 * a consumer-owned element this file cannot set props on. `tabIndex={-1}` is therefore applied
 * imperatively to every anchor in the tree (one effect), because an anchor left in the tab order
 * would give the tree ~26 tab stops and defeat the roving tabindex outright.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent } from 'react'
import type { VaultNote, VaultTreeNode } from 'obsidian-vault-core'
import { foldDiacritics } from 'obsidian-vault-core/search'
import type { VaultChevronRenderer, VaultIconRenderer } from '../context.js'
import { useVault } from '../context.js'
import classes from './vault-nav.module.css'

/** Pixel size of the icon slot; the wrapping span also carries `opacity: 0.75` so an icon sits under
 * the label, not over it. */
const ROW_ICON_SIZE_PX = 14

/** Type-ahead accumulates typed characters within this window before the buffer resets. */
const TYPE_AHEAD_TIMEOUT_MS = 500

export type VaultNavProps = {
  readonly activePath?: string
  /** localStorage key for the persisted expanded-folder set. */
  readonly storageKey?: string
  readonly className?: string
  /** Fires whenever a note row is selected (a plain note, or a folder-note link) — the demo shell's
   * mobile drawer wires this to close itself on navigation; the desktop aside instance leaves it
   * unset. Never fires for a chevron toggle (expanding a folder isn't navigating). */
  readonly onNavigate?: () => void
  /** Renders each folder row's recursive note count, right-aligned and dimmed — see `VaultNavRow`'s
   * count span. Default `false` so every existing caller renders exactly as before. `panels/
   * tree-panel.tsx`'s `VaultTreePanel` passes `true`. */
  readonly showCounts?: boolean
}

/** One tree row: `value` is the vault-relative path. */
type NavNode = {
  readonly value: string
  readonly label: string
  readonly children?: readonly NavNode[]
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

type VisibleChildren = {
  readonly folderNote: VaultNote | undefined
  readonly children: readonly VaultTreeNode[]
}

/** The folder-note (if any) plus the child list with that folder-note filtered out — the ONE place
 * this rule is expressed, read by both `buildTreeNodeData` and `VaultNavRow` so they can never
 * disagree on what's visible under a folder. */
function visibleChildrenOf(node: VaultTreeNode): VisibleChildren {
  const folderNote = folderNoteOf(node)
  const children = (node.children ?? []).filter(
    (child) => folderNote === undefined || child.note?.path !== folderNote.path,
  )
  return { folderNote, children }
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

/** The lookup maps built alongside the `NavNode[]` — see the module doc. `labelIdByPath` is populated
 * separately, in `VaultNav` itself, since it needs `useId()`. */
type TreeBuildResult = {
  readonly data: readonly NavNode[]
  readonly nodesByPath: ReadonlyMap<string, VaultTreeNode>
  readonly namesByPath: ReadonlyMap<string, string>
  readonly hasChildrenByPath: ReadonlyMap<string, boolean>
  readonly selectableValueByPath: ReadonlyMap<string, string>
  readonly labelIdByPath: ReadonlyMap<string, string>
  /** Every folder's own `countNotes(node)` result, keyed by path — see `VaultNavRow`'s count span
   * for why this is read from here instead of calling `countNotes` per row per render. */
  readonly folderCountsByPath: ReadonlyMap<string, number>
}

function buildNavNode(
  nodes: readonly VaultTreeNode[],
  nodesByPath: Map<string, VaultTreeNode>,
  namesByPath: Map<string, string>,
  hasChildrenByPath: Map<string, boolean>,
  selectableValueByPath: Map<string, string>,
  folderCountsByPath: Map<string, number>,
): NavNode[] {
  const out: NavNode[] = []
  for (const node of nodes) {
    if (node.kind === 'note') {
      if (node.note === undefined) continue
      nodesByPath.set(node.path, node)
      namesByPath.set(node.path, node.note.title)
      hasChildrenByPath.set(node.path, false)
      selectableValueByPath.set(node.note.path, node.path)
      out.push({ value: node.path, label: node.note.title })
      continue
    }
    const { folderNote, children } = visibleChildrenOf(node)
    nodesByPath.set(node.path, node)
    namesByPath.set(node.path, node.name)
    hasChildrenByPath.set(node.path, children.length > 0)
    folderCountsByPath.set(node.path, countNotes(node))
    if (folderNote !== undefined) selectableValueByPath.set(folderNote.path, node.path)
    const childData = buildNavNode(
      children,
      nodesByPath,
      namesByPath,
      hasChildrenByPath,
      selectableValueByPath,
      folderCountsByPath,
    )
    out.push({
      value: node.path,
      label: node.name,
      ...(childData.length > 0 && { children: childData }),
    })
  }
  return out
}

/** Hand-drawn, icon-library-free chevron — replaces the old literal `▸` glyph. Always points right;
 * `RowChevron` rotates the wrapping box on expand. */
function DefaultChevronIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width={10}
      height={10}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5.5 3l5 5-5 5" />
    </svg>
  )
}

type FallbackIconKind = 'folder-open' | 'folder-closed' | 'note'

/** Built-in row icon used whenever Iconize has no `node.icon`, or the consumer supplied no
 * `renderIcon` — see the module doc's icon-slot paragraph. Hand-drawn, icon-library-free. */
function FallbackIcon({ kind }: { readonly kind: FallbackIconKind }) {
  const shared = {
    viewBox: '0 0 16 16',
    width: ROW_ICON_SIZE_PX,
    height: ROW_ICON_SIZE_PX,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.3,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': 'true' as const,
  }
  if (kind === 'folder-open') {
    return (
      <svg {...shared}>
        <path d="M1.5 5.5a1 1 0 0 1 1-1h3.4l1.2 1.3H13a1 1 0 0 1 .97 1.24l-.9 3.6a1 1 0 0 1-.97.76H3a1 1 0 0 1-1-1z" />
      </svg>
    )
  }
  if (kind === 'folder-closed') {
    return (
      <svg {...shared}>
        <path d="M1.5 4.5a1 1 0 0 1 1-1h3.4l1.2 1.3H13a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H2.5a1 1 0 0 1-1-1z" />
      </svg>
    )
  }
  return (
    <svg {...shared}>
      <path d="M4 1.5h5L12.5 5v9a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z" />
      <path d="M9 1.5V5h3.5" />
    </svg>
  )
}

type RowLabelProps = {
  /** Matches the `aria-labelledby` stamped onto this row's `<li>`. */
  readonly id: string
  readonly label: string
  /** A folder label rests muted and lifts to full ink on row hover; a note label rests at full ink. */
  readonly muted?: boolean
  readonly strong: boolean
  /** Marks the row as navigable in its own right — see the underline note below. */
  readonly underline?: boolean
}

/**
 * The text this file owns inside a row. The `text-decoration-line` is always set HERE, never left to
 * an ancestor: a descendant that specifies its own value stops the anchor's underline from painting
 * through it regardless of the anchor's computed value — the same belt to `vault-nav.module.css`'s
 * suspenders. `flex: 1` (in CSS) lets this component also serve as the flex item directly (the
 * toggle-only folder-label case, which has no wrapping wrapper of its own).
 *
 * `underline` is that decision made deliberately rather than inherited. Obsidian's own explorer
 * underlines exactly those folders that have a folder note, because those rows do two different
 * things — the chevron expands, the label navigates — and nothing else in the row distinguishes
 * them from a folder that only expands. The underline is drawn at 25% of the label's own color (CSS
 * `.labelUnderline`) rather than the browser default, which lands on the text at full strength and
 * reads as a link in a body of prose instead of a quiet affordance in a dense tree.
 */
function RowLabel({ id, label, muted = false, strong, underline = false }: RowLabelProps) {
  const className = [
    classes.label,
    muted && classes.labelMuted,
    strong && classes.labelStrong,
    underline ? classes.labelUnderline : classes.labelPlain,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <span id={id} className={className} data-underline={underline || undefined}>
      {label}
    </span>
  )
}

type RowIconProps = {
  readonly icon: string | undefined
  readonly renderIcon: VaultIconRenderer | undefined
  readonly fallback: FallbackIconKind
}

/** Renders `node.icon` via the consumer's `renderIcon` seam when both are present, else the built-in
 * `FallbackIcon`. `aria-hidden` because the row's accessible name is entirely the label. */
function RowIcon({ icon, renderIcon, fallback }: RowIconProps) {
  const content =
    icon !== undefined && renderIcon !== undefined ? (
      renderIcon(icon)
    ) : (
      <FallbackIcon kind={fallback} />
    )
  return (
    <span aria-hidden="true" className={classes.rowIcon}>
      {content}
    </span>
  )
}

type RowChevronProps = {
  readonly expanded: boolean
  readonly onToggle: () => void
  readonly renderChevron: VaultChevronRenderer | undefined
}

/** The chevron box also serves as the notes' alignment spacer (rendered empty, un-clickable, via
 * `RowChevronSpacer` below) — same box, same width at every depth and pointer density. The rotation
 * is CSS (`data-expanded`), reduced-motion aware. `stopPropagation` keeps this click from ALSO
 * bubbling into the row's own onClick (which would double-toggle a folder-note-less folder) or the
 * anchor's onNavigate (folder-note case) — see `VaultNavRow`. `data-testid` is a test-only hook: the
 * chevron is `aria-hidden` and carries no text an a11y query can target. */
function RowChevron({ expanded, onToggle, renderChevron }: RowChevronProps) {
  return (
    // oxlint-disable-next-line basalt/primitive-bypass -- decorative, aria-hidden chevron; the row's own treeitem handles keyboard expand/collapse, so a button here would be a duplicate tab stop
    <span
      className={classes.chevron}
      aria-hidden="true"
      data-testid="vault-nav-chevron"
      data-expanded={expanded || undefined}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
    >
      {renderChevron !== undefined ? renderChevron() : <DefaultChevronIcon />}
    </span>
  )
}

/** Empty, un-clickable — reserves the exact same box `RowChevron` occupies so note and folder labels
 * stay aligned at every depth and pointer density. */
function RowChevronSpacer() {
  return <span className={classes.chevron} aria-hidden="true" />
}

type VaultNavRowProps = {
  readonly vaultNode: VaultTreeNode
  /** Matches the `aria-labelledby` stamped onto this row's `<li>`. */
  readonly labelId: string
  readonly active: boolean
  readonly expanded: boolean
  readonly hasChildren: boolean
  readonly onToggle: () => void
  readonly onNavigate: (() => void) | undefined
  readonly showCounts: boolean
  /** Folder-only — `folderCountsByPath.get(vaultNode.path)`, precomputed once per tree build rather
   * than walked here. Unused when `vaultNode.kind === 'note'`. */
  readonly count: number | undefined
}

/** The content rendered INSIDE a row's `<li>`. */
function VaultNavRow({
  vaultNode,
  labelId,
  active,
  expanded,
  hasChildren,
  onToggle,
  onNavigate,
  showCounts,
  count,
}: VaultNavRowProps) {
  const { hrefFor, renderLink, renderIcon, renderChevron } = useVault()

  if (vaultNode.kind === 'note') {
    if (vaultNode.note === undefined) return null
    const note = vaultNode.note
    return (
      // oxlint-disable-next-line basalt/primitive-bypass -- the row is the content of a `treeitem` `li`; the link inside is the real control and this click only reports navigation
      <div className={classes.row} data-active={active || undefined} onClick={onNavigate}>
        <RowChevronSpacer />
        <RowIcon icon={vaultNode.icon} renderIcon={renderIcon} fallback="note" />
        <div className={`${classes.anchorReset} ${classes.grow}`}>
          {renderLink(hrefFor(note), <RowLabel id={labelId} label={note.title} strong={active} />)}
        </div>
      </div>
    )
  }

  const folderNote = folderNoteOf(vaultNode)

  return (
    // oxlint-disable-next-line basalt/primitive-bypass -- the row is the content of a `treeitem` `li`; keyboard toggling lives on the tree, and this click is the pointer shortcut
    <div
      className={classes.row}
      data-active={active || undefined}
      // A folder with no folder-note has no link of its own — the whole row toggles, not just the
      // chevron. A folder WITH one only toggles from the chevron; the row's click goes to the link
      // instead, via the wrapping anchorReset div's own onClick below.
      onClick={folderNote === undefined ? onToggle : undefined}
    >
      <RowChevron
        expanded={hasChildren && expanded}
        onToggle={onToggle}
        renderChevron={renderChevron}
      />
      <RowIcon
        icon={vaultNode.icon}
        renderIcon={renderIcon}
        fallback={hasChildren && expanded ? 'folder-open' : 'folder-closed'}
      />
      {folderNote !== undefined ? (
        // oxlint-disable-next-line basalt/primitive-bypass -- wraps the real link; this click only reports navigation
        <div className={`${classes.anchorReset} ${classes.grow}`} onClick={onNavigate}>
          {renderLink(
            hrefFor(folderNote),
            <RowLabel id={labelId} label={vaultNode.name} muted strong underline />,
          )}
        </div>
      ) : (
        <RowLabel id={labelId} label={vaultNode.name} muted strong />
      )}
      {showCounts && (
        // `aria-hidden`: the row's accessible name is already computed via `aria-labelledby`
        // (pointing at `labelId`) — a bare number here is excluded from that computation, and
        // stamping it anyway keeps this span inert under any future a11y-name strategy too.
        <span aria-hidden="true" className={classes.count}>
          {count}
        </span>
      )}
    </div>
  )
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

type UseTreeKeyboardOptions = {
  readonly rootRef: { readonly current: HTMLUListElement | null }
  readonly namesByPath: ReadonlyMap<string, string>
  readonly hasChildrenByPath: ReadonlyMap<string, boolean>
  readonly expandedSet: ReadonlySet<string>
  readonly toggleExpanded: (path: string) => void
  readonly setExpandedPath: (path: string, open: boolean) => void
}

/** The WAI-ARIA tree keys, on one delegated `keydown` at the root: ArrowUp/Down, ArrowRight (open,
 * else step into the subtree), ArrowLeft (close, else step to the parent), Home, End, Enter, Space
 * and type-ahead. Reads the focused `<li>` from the event target and `[role="treeitem"]` document
 * order as the visible order — a collapsed folder's subtree is not in the DOM. Enter and Space
 * toggle a folder, never a leaf note, so a leaf path can never reach the persisted expanded set. */
function useTreeKeyboard({
  rootRef,
  namesByPath,
  hasChildrenByPath,
  expandedSet,
  toggleExpanded,
  setExpandedPath,
}: UseTreeKeyboardOptions): (event: KeyboardEvent<HTMLUListElement>) => void {
  const typeAheadBufferRef = useRef('')
  const typeAheadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      if (typeAheadTimerRef.current !== undefined) clearTimeout(typeAheadTimerRef.current)
    },
    [],
  )

  const handleTypeAhead = useCallback(
    (char: string, items: readonly HTMLElement[], currentIndex: number) => {
      if (typeAheadTimerRef.current !== undefined) clearTimeout(typeAheadTimerRef.current)
      typeAheadBufferRef.current += char
      const buffer = foldDiacritics(typeAheadBufferRef.current.toLowerCase())
      typeAheadTimerRef.current = setTimeout(() => {
        typeAheadBufferRef.current = ''
      }, TYPE_AHEAD_TIMEOUT_MS)

      const count = items.length
      if (count === 0 || buffer === '') return
      // Scan circularly starting just after the current node, so repeated presses of the same
      // letter cycle through every match instead of always landing on the first one.
      for (let offset = 1; offset <= count; offset++) {
        const candidate = items[(currentIndex + offset + count) % count]
        const path = candidate?.dataset['value']
        const name = path === undefined ? undefined : namesByPath.get(path)
        if (
          candidate !== undefined &&
          name !== undefined &&
          foldDiacritics(name.toLowerCase()).startsWith(buffer)
        ) {
          candidate.focus()
          return
        }
      }
    },
    [namesByPath],
  )

  return useCallback(
    (event: KeyboardEvent<HTMLUListElement>) => {
      const root = rootRef.current
      const target = event.target
      if (root === null || !(target instanceof HTMLElement)) return
      const current = target.closest<HTMLElement>('[role="treeitem"]')
      if (current === null) return
      const items = Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]'))
      const currentIndex = items.indexOf(current)
      const path = current.dataset['value']
      const isFolder = path !== undefined && hasChildrenByPath.get(path) === true
      const isOpen = path !== undefined && expandedSet.has(path)

      switch (event.key) {
        case 'ArrowDown': {
          event.preventDefault()
          items[currentIndex + 1]?.focus()
          return
        }
        case 'ArrowUp': {
          event.preventDefault()
          items[currentIndex - 1]?.focus()
          return
        }
        case 'ArrowRight': {
          event.preventDefault()
          if (!isFolder || path === undefined) return
          if (!isOpen) setExpandedPath(path, true)
          else items[currentIndex + 1]?.focus()
          return
        }
        case 'ArrowLeft': {
          event.preventDefault()
          if (isFolder && isOpen && path !== undefined) {
            setExpandedPath(path, false)
            return
          }
          current.parentElement?.closest<HTMLElement>('[role="treeitem"]')?.focus()
          return
        }
        case 'Home': {
          event.preventDefault()
          items[0]?.focus()
          return
        }
        case 'End': {
          event.preventDefault()
          items[items.length - 1]?.focus()
          return
        }
        case 'Enter': {
          event.preventDefault()
          // Click the anchor if the row has one (reusing the exact same path a mouse click takes,
          // onNavigate included), else toggle the folder.
          const anchor = current.querySelector<HTMLAnchorElement>(':scope > div a')
          if (anchor !== null) {
            anchor.click()
            return
          }
          if (isFolder && path !== undefined) toggleExpanded(path)
          return
        }
        case ' ': {
          event.preventDefault()
          if (isFolder && path !== undefined) toggleExpanded(path)
          return
        }
        default: {
          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            handleTypeAhead(event.key, items, currentIndex)
          }
        }
      }
    },
    [rootRef, hasChildrenByPath, expandedSet, toggleExpanded, setExpandedPath, handleTypeAhead],
  )
}

type VaultNavBranchProps = {
  readonly nodes: readonly NavNode[]
  readonly nodesByPath: ReadonlyMap<string, VaultTreeNode>
  readonly labelIdByPath: ReadonlyMap<string, string>
  readonly folderCountsByPath: ReadonlyMap<string, number>
  readonly expandedSet: ReadonlySet<string>
  readonly selectedValue: string | undefined
  readonly tabbableValue: string | undefined
  readonly onToggle: (path: string) => void
  readonly onNavigate: (() => void) | undefined
  readonly showCounts: boolean
}

/** One level of the tree: a list of `<li role="treeitem">`, each folder's open subtree a nested
 * `<ul role="group">`. Collapsed subtrees are not rendered at all. */
function VaultNavBranch({ nodes, ...rest }: VaultNavBranchProps) {
  return (
    <>
      {nodes.map((node) => {
        const vaultNode = rest.nodesByPath.get(node.value)
        const labelId = rest.labelIdByPath.get(node.value)
        if (vaultNode === undefined || labelId === undefined) return null
        const hasChildren = node.children !== undefined && node.children.length > 0
        const open = hasChildren && rest.expandedSet.has(node.value)
        const active = node.value === rest.selectedValue
        return (
          <li
            key={node.value}
            role="treeitem"
            className={classes.item}
            data-value={node.value}
            aria-labelledby={labelId}
            aria-selected={active}
            {...(hasChildren && { 'aria-expanded': open })}
            tabIndex={node.value === rest.tabbableValue ? 0 : -1}
          >
            <VaultNavRow
              vaultNode={vaultNode}
              labelId={labelId}
              active={active}
              expanded={open}
              hasChildren={hasChildren}
              onToggle={() => rest.onToggle(node.value)}
              onNavigate={rest.onNavigate}
              showCounts={rest.showCounts}
              count={rest.folderCountsByPath.get(node.value)}
            />
            {open && node.children !== undefined && (
              <ul role="group" className={classes.group}>
                <VaultNavBranch nodes={node.children} {...rest} />
              </ul>
            )}
          </li>
        )
      })}
    </>
  )
}

/** Values of every row currently in the DOM, depth-first — the visible order. */
function visibleValues(nodes: readonly NavNode[], expandedSet: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const node of nodes) {
    out.push(node.value)
    if (node.children !== undefined && expandedSet.has(node.value)) {
      out.push(...visibleValues(node.children, expandedSet))
    }
  }
  return out
}

export function VaultNav({
  activePath,
  storageKey = 'basalt-ui-obsidian:vault-nav-expanded',
  className,
  onNavigate,
  showCounts = false,
}: VaultNavProps) {
  const { index } = useVault()
  const rootRef = useRef<HTMLUListElement>(null)
  const [focusedPath, setFocusedPath] = useState<string | undefined>(undefined)

  // Per-instance prefix so two simultaneously-mounted `VaultNav`s (the desktop sidebar and the
  // mobile drawer) never stamp the same `id` — see the module doc.
  const reactId = useId()

  const {
    data,
    nodesByPath,
    namesByPath,
    hasChildrenByPath,
    selectableValueByPath,
    labelIdByPath,
    folderCountsByPath,
  } = useMemo<TreeBuildResult>(() => {
    const nodesByPath = new Map<string, VaultTreeNode>()
    const namesByPath = new Map<string, string>()
    const hasChildrenByPath = new Map<string, boolean>()
    const selectableValueByPath = new Map<string, string>()
    const folderCountsByPath = new Map<string, number>()
    const data = buildNavNode(
      index.tree.children ?? [],
      nodesByPath,
      namesByPath,
      hasChildrenByPath,
      selectableValueByPath,
      folderCountsByPath,
    )
    // Index-based, not derived from the path's characters — see the module doc. `nodesByPath`'s
    // iteration order is the exact depth-first order `buildNavNode` just walked.
    const labelIdByPath = new Map<string, string>()
    let labelIndex = 0
    for (const path of nodesByPath.keys()) {
      labelIdByPath.set(path, `vault-nav-label-${reactId}-${labelIndex}`)
      labelIndex += 1
    }
    return {
      data,
      nodesByPath,
      namesByPath,
      hasChildrenByPath,
      selectableValueByPath,
      labelIdByPath,
      folderCountsByPath,
    }
  }, [index.tree, reactId])

  const defaultExpanded = useMemo(
    () => (activePath === undefined ? [] : ancestorFolderPaths(activePath)),
    [activePath],
  )
  const [expanded, updateExpanded] = useStoredPaths(storageKey, defaultExpanded)

  // Collapsed-except-active-path: REPLACES the expanded set with the new active note's ancestors
  // rather than unioning into it, so a folder opened while reading one note does not stay expanded
  // forever after navigating to an unrelated one. A no-op guard keeps this from writing to storage
  // (and re-rendering) when the ancestors haven't actually changed.
  useEffect(() => {
    if (activePath === undefined) return
    const ancestors = ancestorFolderPaths(activePath)
    updateExpanded((prev) => (sameMembers(prev, ancestors) ? prev : ancestors))
  }, [activePath, updateExpanded])

  const expandedSet = useMemo(() => new Set(expanded), [expanded])

  // Only a folder with visible children ever enters the persisted set: a leaf path would be
  // harmless-but-growing cruft.
  const setExpandedPath = useCallback(
    (path: string, open: boolean) => {
      if (hasChildrenByPath.get(path) !== true) return
      updateExpanded((prev) => {
        const has = prev.includes(path)
        if (open === has) return prev
        return open ? [...prev, path] : prev.filter((p) => p !== path)
      })
    },
    [hasChildrenByPath, updateExpanded],
  )
  const toggleExpanded = useCallback(
    (path: string) => setExpandedPath(path, !expandedSet.has(path)),
    [setExpandedPath, expandedSet],
  )

  // Derived, never held. A folder-note's selectable `value` is its FOLDER's path
  // (`selectableValueByPath`), not the note's own path, since that's the row rendered.
  const selectedValue = activePath === undefined ? undefined : selectableValueByPath.get(activePath)

  // Exactly one row is tabbable: the one that last had focus, falling back to the active row, then
  // the first row. Validated against the rows actually in the DOM, so a focused row unmounted by an
  // ancestor collapsing (no new focus event) cannot take the whole tree out of the Tab order.
  const visible = useMemo(() => visibleValues(data, expandedSet), [data, expandedSet])
  const tabbableValue =
    [focusedPath, selectedValue].find((value) => value !== undefined && visible.includes(value)) ??
    visible[0]

  const handleKeyDown = useTreeKeyboard({
    rootRef,
    namesByPath,
    hasChildrenByPath,
    expandedSet,
    toggleExpanded,
    setExpandedPath,
  })

  // Single delegated focus tracker — `focusin` bubbles, and with exactly one listener (at the tree
  // root, not one per row) `event.target` is unambiguously the `<li>` that actually received focus.
  const handleFocus = useCallback((event: FocusEvent<HTMLUListElement>) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'treeitem') return
    setFocusedPath(target.dataset['value'])
  }, [])

  // Anchors rendered through the consumer's `renderLink` stay out of the tab order — see the
  // module doc. Re-runs when the rendered rows change.
  useEffect(() => {
    for (const anchor of rootRef.current?.querySelectorAll('a') ?? []) anchor.tabIndex = -1
  }, [data, expandedSet])

  // Scroll the active row into view — re-runs once `expanded` actually contains the new active
  // path's ancestors (the effect above sets that), so the row exists in the DOM by the time this
  // queries for it. `scrollIntoView` is unavailable in some test DOMs, hence the guard.
  useEffect(() => {
    if (activePath === undefined) return
    const activeRow = rootRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    if (activeRow === null || activeRow === undefined) return
    if (typeof activeRow.scrollIntoView !== 'function') return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    activeRow.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [activePath, expanded])

  return (
    <ul
      ref={rootRef}
      role="tree"
      aria-label="Vault notes"
      className={className === undefined ? classes.tree : `${classes.tree} ${className}`}
      onKeyDown={handleKeyDown}
      onFocus={handleFocus}
    >
      <VaultNavBranch
        nodes={data}
        nodesByPath={nodesByPath}
        labelIdByPath={labelIdByPath}
        folderCountsByPath={folderCountsByPath}
        expandedSet={expandedSet}
        selectedValue={selectedValue}
        tabbableValue={tabbableValue}
        onToggle={toggleExpanded}
        onNavigate={onNavigate}
        showCounts={showCounts}
      />
    </ul>
  )
}
