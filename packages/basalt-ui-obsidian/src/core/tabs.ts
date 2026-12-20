/**
 * The tab set of a note reader as plain data: open tabs, each with its own back and forward
 * history, and the closed notes that can be reopened. Every operation returns a new state, or the
 * same object when it changes nothing, so a store can skip a write and React can skip a render.
 * `tabs` is always in drawing order, pinned tabs first.
 */
export type NoteTab = {
  readonly id: string
  /** The note paths this tab showed, oldest first. Never empty. */
  readonly history: readonly string[]
  /** The index in `history` of the note the tab shows. */
  readonly cursor: number
  readonly pinned: boolean
}

export type TabsState = {
  readonly tabs: readonly NoteTab[]
  readonly active?: string
  /** The paths of closed tabs, newest first. */
  readonly closed: readonly string[]
  /** Counts the tabs ever opened, so an id is never used twice. */
  readonly seq: number
}

export const EMPTY_TABS: TabsState = { tabs: [], closed: [], seq: 0 }

const MAX_CLOSED = 20
const MAX_HISTORY = 100

export function tabPath(tab: NoteTab): string {
  return tab.history[tab.cursor] ?? ''
}

export function activeTab(state: TabsState): NoteTab | undefined {
  return state.tabs.find((tab) => tab.id === state.active)
}

function replaceTab(state: TabsState, next: NoteTab): TabsState {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === next.id ? next : tab)) }
}

/** A new tab on `path`, after the active one (never among the pinned), and active. */
function addTab(state: TabsState, path: string): TabsState {
  const seq = state.seq + 1
  const tab: NoteTab = { id: `tab-${seq}`, history: [path], cursor: 0, pinned: false }
  const at = state.tabs.findIndex((other) => other.id === state.active)
  const after = at < 0 ? state.tabs.length : at + 1
  const position = Math.max(after, state.tabs.filter((other) => other.pinned).length)
  return { ...state, tabs: state.tabs.toSpliced(position, 0, tab), active: tab.id, seq }
}

/**
 * Shows `path`: pushed after the active tab's cursor, dropping the forward entries, or in a tab of
 * its own with `newTab` (and when no tab is active). A pinned active tab is never written to: the
 * note goes to the tab already showing it, else to a tab of its own.
 */
export function openNote(
  state: TabsState,
  path: string,
  options: { readonly newTab?: boolean } = {},
): TabsState {
  const tab = activeTab(state)
  if (options.newTab === true || tab === undefined) return addTab(state, path)
  if (tabPath(tab) === path) return state
  // A pinned tab keeps its note: the path goes to the tab already showing it, else to a tab of its own.
  if (tab.pinned) {
    const showing = state.tabs.find((other) => tabPath(other) === path)
    return showing === undefined ? addTab(state, path) : activate(state, showing.id)
  }
  const history = [...tab.history.slice(0, tab.cursor + 1), path].slice(-MAX_HISTORY)
  return replaceTab(state, { ...tab, history, cursor: history.length - 1 })
}

export function activate(state: TabsState, id: string): TabsState {
  if (state.active === id || !state.tabs.some((tab) => tab.id === id)) return state
  return { ...state, active: id }
}

/** The state without the tabs `keep` refuses; a dropped active tab hands over to the right
 * neighbour that stays, else the left one. */
function dropTabs(state: TabsState, keep: (tab: NoteTab) => boolean): TabsState {
  const tabs = state.tabs.filter(keep)
  if (tabs.length === state.tabs.length) return state
  const at = state.tabs.findIndex((tab) => tab.id === state.active)
  const next =
    at < 0 ? undefined : (state.tabs.slice(at).find(keep) ?? state.tabs.slice(0, at).findLast(keep))
  const { active: _active, ...rest } = state
  return { ...rest, tabs, ...(next !== undefined && { active: next.id }) }
}

function remember(state: TabsState, gone: readonly NoteTab[]): TabsState {
  const closed = [...gone.map(tabPath).toReversed(), ...state.closed].slice(0, MAX_CLOSED)
  return { ...state, closed }
}

export function closeTab(state: TabsState, id: string): TabsState {
  const gone = state.tabs.filter((tab) => tab.id === id)
  if (gone.length === 0) return state
  return remember(
    dropTabs(state, (tab) => tab.id !== id),
    gone,
  )
}

/** Closes every unpinned tab but `id`; when the active one goes, `id` becomes active. */
export function closeOtherTabs(state: TabsState, id: string): TabsState {
  if (!state.tabs.some((tab) => tab.id === id)) return state
  const keep = (tab: NoteTab) => tab.pinned || tab.id === id
  const gone = state.tabs.filter((tab) => !keep(tab))
  if (gone.length === 0) return state
  const active = gone.some((tab) => tab.id === state.active) ? id : state.active
  return remember(
    {
      ...state,
      tabs: state.tabs.filter(keep),
      ...(active !== undefined && { active }),
    },
    gone,
  )
}

/** Opens the newest closed note again, in a new tab. */
export function reopenClosed(state: TabsState): TabsState {
  const [path, ...closed] = state.closed
  return path === undefined ? state : addTab({ ...state, closed }, path)
}

/** Pins or unpins a tab; it moves to the boundary between the pinned tabs and the others. */
export function pin(state: TabsState, id: string, pinned = true): TabsState {
  const tab = state.tabs.find((other) => other.id === id)
  if (tab === undefined || tab.pinned === pinned) return state
  const others = state.tabs.filter((other) => other.id !== id)
  const boundary = others.filter((other) => other.pinned).length
  return { ...state, tabs: others.toSpliced(boundary, 0, { ...tab, pinned }) }
}

/** Moves a tab to index `to`, kept on its own side of the pinned boundary. */
export function moveTab(state: TabsState, id: string, to: number): TabsState {
  const from = state.tabs.findIndex((tab) => tab.id === id)
  const tab = state.tabs[from]
  if (tab === undefined) return state
  const pinnedCount = state.tabs.filter((other) => other.pinned).length
  const first = tab.pinned ? 0 : pinnedCount
  const last = tab.pinned ? pinnedCount - 1 : state.tabs.length - 1
  const position = Math.min(last, Math.max(first, to))
  if (position === from) return state
  return { ...state, tabs: state.tabs.toSpliced(from, 1).toSpliced(position, 0, tab) }
}

function step(state: TabsState, by: 1 | -1): TabsState {
  const tab = activeTab(state)
  if (tab === undefined) return state
  const cursor = tab.cursor + by
  if (cursor < 0 || cursor >= tab.history.length) return state
  return replaceTab(state, { ...tab, cursor })
}

export function back(state: TabsState): TabsState {
  return step(state, -1)
}

export function forward(state: TabsState): TabsState {
  return step(state, 1)
}

/**
 * The state as it reads against the notes that exist: a tab whose shown note is gone is closed
 * without being remembered, and gone notes leave the histories and the closed list.
 */
export function pruneTabs(state: TabsState, exists: (path: string) => boolean): TabsState {
  const complete =
    state.closed.every(exists) && state.tabs.every((tab) => tab.history.every(exists))
  if (complete) return state
  const kept = dropTabs(state, (tab) => exists(tabPath(tab)))
  return {
    ...kept,
    closed: kept.closed.filter(exists),
    tabs: kept.tabs.map((tab) => ({
      ...tab,
      history: tab.history.filter(exists),
      cursor: tab.history.slice(0, tab.cursor).filter(exists).length,
    })),
  }
}
