/**
 * `useNoteTabs` — the note tabs of one reader, over a `TabsStore`. The route stays the host's:
 * the hook records the note the host shows (`activePath`) and asks for another one (`onOpen`) when
 * the reader picks a tab or moves through its history.
 */
import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import { persisted } from 'basalt-ui'
import {
  activate,
  activeTab,
  back,
  closeOtherTabs,
  closeTab,
  EMPTY_TABS,
  forward,
  moveTab,
  openNote,
  pin,
  pruneTabs,
  reopenClosed,
  tabPath,
} from '../core/tabs.js'
import type { NoteTab, TabsState } from '../core/tabs.js'
import { useVault } from '../context.js'

/**
 * Where the tabs live. `read` returns the current state and the SAME object until it changes (React
 * compares snapshots by identity), and it returns what was last written: a store over a server
 * loads before the reader mounts. A store calls every `subscribe`d listener after each change.
 * Methods are called detached, so they must not rely on `this`; keep the store's identity stable.
 */
export type TabsStore = {
  read(): TabsState
  write(next: TabsState): void
  subscribe(listener: () => void): () => void
}

const persistedTabs = persisted<TabsState>('basalt-ui-obsidian:tabs', {
  version: 1,
  initial: EMPTY_TABS,
})

const deviceStore: TabsStore = {
  read: () => persistedTabs.get(),
  write: (next) => persistedTabs.set(() => next),
  subscribe: (listener) => persistedTabs.subscribe(listener),
}

/** The per-device store, one `persisted` key (`basalt-ui-obsidian:tabs`, version 1) shared by every
 * reader and browser tab. Every call returns the same store. */
export function localTabsStore(): TabsStore {
  return deviceStore
}

/**
 * What is written for `next`, the change of the pruned state: the stored tabs whose shown note the
 * index does not list stay stored, whole and near their stored place, so a note that appears later
 * gets its tab back. Pinned ones stay before the others.
 */
function keepHidden(
  stored: TabsState,
  next: TabsState,
  exists: (path: string) => boolean,
): TabsState {
  const hidden = stored.tabs
    .map((tab, index) => ({ tab, index }))
    .filter(({ tab }) => !exists(tabPath(tab)))
  if (hidden.length === 0) return next
  const tabs = [...next.tabs]
  for (const { tab, index } of hidden) {
    // Right after the nearest stored tab before it that is still drawn, else first.
    const kept = stored.tabs
      .slice(0, index)
      .findLast((other) => tabs.some((t) => t.id === other.id))
    const after = kept === undefined ? 0 : tabs.findIndex((t) => t.id === kept.id) + 1
    const pinnedCount = tabs.filter((other) => other.pinned).length
    const first = tab.pinned ? 0 : pinnedCount
    const last = tab.pinned ? pinnedCount : tabs.length
    tabs.splice(Math.min(last, Math.max(first, after)), 0, tab)
  }
  return { ...next, tabs }
}

export type UseNoteTabsOptions = {
  /** The path of the note the host shows; `undefined` on a page that is not a note. */
  readonly activePath: string | undefined
  /** Show this note: the reader picked a tab, or went back, forward or reopened one. */
  readonly onOpen: (path: string) => void
  /** Default: `localTabsStore()`. */
  readonly store?: TabsStore
}

export type UseNoteTabs = {
  /** The open tabs in drawing order, pinned ones first; a deleted note's tab is left out. */
  readonly tabs: readonly NoteTab[]
  /** The id of the tab showing `activePath`, or `''` when none does. */
  readonly activeId: string
  readonly canBack: boolean
  readonly canForward: boolean
  readonly canReopen: boolean
  select(id: string): void
  /** Opens a note, in a tab of its own with `newTab`. */
  open(path: string, options?: { readonly newTab?: boolean }): void
  close(id: string): void
  closeOthers(id: string): void
  pin(id: string, pinned: boolean): void
  move(id: string, to: number): void
  back(): void
  forward(): void
  reopen(): void
}

export function useNoteTabs({
  activePath,
  onOpen,
  store = deviceStore,
}: UseNoteTabsOptions): UseNoteTabs {
  const { index } = useVault()
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store])
  const stored = useSyncExternalStore(subscribe, store.read)
  const exists = (path: string): boolean => index.byPath.has(path)
  const state = pruneTabs(stored, exists)
  const active = activeTab(state)
  const shown = active !== undefined && tabPath(active) === activePath ? active : undefined

  // Keyed on the route and on whether the index lists it (a note can open before its index entry
  // arrives): a change to the tabs (the last one closed) must not record the note on screen again.
  const listed = activePath !== undefined && exists(activePath)
  const record = useEffectEvent((path: string): void => {
    const stored = store.read()
    const before = pruneTabs(stored, exists)
    const next = openNote(before, path)
    if (next !== before) store.write(keepHidden(stored, next, exists))
  })
  useEffect(() => {
    if (listed && activePath !== undefined) record(activePath)
  }, [activePath, listed])

  /** Writes what `change` makes of the stored state, then asks the host for the note the active tab
   * now shows: always with `follow`, else only when the note on screen was closed. */
  const apply = (change: (current: TabsState) => TabsState, follow: boolean): void => {
    const stored = store.read()
    const before = pruneTabs(stored, exists)
    const next = change(before)
    if (next !== before) store.write(keepHidden(stored, next, exists))
    const tab = activeTab(next)
    if (tab === undefined) return
    const wasShown = activeTab(before)
    const closedShown =
      wasShown !== undefined &&
      tabPath(wasShown) === activePath &&
      !next.tabs.some((other) => other.id === wasShown.id)
    if (follow || closedShown) onOpen(tabPath(tab))
  }

  return {
    tabs: state.tabs,
    activeId: shown?.id ?? '',
    canBack: shown !== undefined && shown.cursor > 0,
    canForward: shown !== undefined && shown.cursor < shown.history.length - 1,
    canReopen: state.closed.length > 0,
    select: (id) => apply((current) => activate(current, id), true),
    open: (path, options) => apply((current) => openNote(current, path, options), true),
    close: (id) => apply((current) => closeTab(current, id), false),
    closeOthers: (id) => apply((current) => closeOtherTabs(current, id), false),
    pin: (id, pinned) => apply((current) => pin(current, id, pinned), false),
    move: (id, to) => apply((current) => moveTab(current, id, to), false),
    back: () => apply(back, true),
    forward: () => apply(forward, true),
    reopen: () => apply(reopenClosed, true),
  }
}
