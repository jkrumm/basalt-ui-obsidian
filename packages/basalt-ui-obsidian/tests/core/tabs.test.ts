import { describe, expect, test } from 'bun:test'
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
} from '../../src/core/tabs.js'
import type { NoteTab, TabsState } from '../../src/core/tabs.js'

/** One tab per path, the last one active. */
function opened(...paths: string[]): TabsState {
  return paths.reduce((state, path) => openNote(state, path, { newTab: true }), EMPTY_TABS)
}

const paths = (state: TabsState): string[] => state.tabs.map(tabPath)
const shown = (state: TabsState): string | undefined => {
  const tab = activeTab(state)
  return tab && tabPath(tab)
}
const idOf = (state: TabsState, path: string): string =>
  state.tabs.find((tab) => tabPath(tab) === path)?.id ?? ''

describe('note tabs', () => {
  test('openNote pushes onto the active tab and drops forward history', () => {
    let state = openNote(openNote(EMPTY_TABS, 'a'), 'b')
    expect(paths(state)).toEqual(['b'])
    state = openNote(back(state), 'c')
    expect(state.tabs[0]?.history).toEqual(['a', 'c'])
    expect(forward(state)).toBe(state)
    expect(openNote(state, 'c')).toBe(state)
  })

  test('newTab appends after the active tab', () => {
    let state = opened('a', 'b')
    state = openNote(activate(state, idOf(state, 'a')), 'c', { newTab: true })
    expect(paths(state)).toEqual(['a', 'c', 'b'])
    expect(shown(state)).toBe('c')
  })

  test('closing the active tab activates the right neighbour, else the left', () => {
    let state = opened('a', 'b', 'c')
    state = closeTab(activate(state, idOf(state, 'b')), idOf(state, 'b'))
    expect(shown(state)).toBe('c')
    state = closeTab(state, idOf(state, 'c'))
    expect(shown(state)).toBe('a')
    state = closeTab(state, idOf(state, 'a'))
    expect(shown(state)).toBeUndefined()
    expect(state.closed).toEqual(['a', 'c', 'b'])
  })

  test('reopenClosed restores the newest closed note in a new tab', () => {
    let state = opened('a', 'b', 'c')
    state = closeTab(closeTab(state, idOf(state, 'a')), idOf(state, 'b'))
    state = reopenClosed(state)
    expect(paths(state)).toEqual(['c', 'b'])
    expect(shown(state)).toBe('b')
    expect(state.closed).toEqual(['a'])
  })

  test('the closed list keeps the newest 20', () => {
    let state = opened(...Array.from({ length: 25 }, (_, i) => `n${i}`))
    for (const tab of state.tabs) state = closeTab(state, tab.id)
    expect(state.closed).toHaveLength(20)
    expect(state.closed[0]).toBe('n24')
  })

  test('pinned tabs sort first and a move does not cross the boundary', () => {
    let state = opened('a', 'b', 'c')
    state = pin(state, idOf(state, 'c'))
    expect(paths(state)).toEqual(['c', 'a', 'b'])
    expect(paths(moveTab(state, idOf(state, 'b'), 0))).toEqual(['c', 'b', 'a'])
    expect(moveTab(state, idOf(state, 'c'), 2)).toBe(state)
    expect(paths(pin(state, idOf(state, 'c'), false))).toEqual(['c', 'a', 'b'])
    const fromPinned = openNote(activate(state, idOf(state, 'c')), 'd', { newTab: true })
    expect(paths(fromPinned)).toEqual(['c', 'd', 'a', 'b'])
  })

  test('openNote on a pinned active tab leaves it alone and shows the note in another tab', () => {
    let state = opened('a', 'b')
    state = pin(activate(state, idOf(state, 'a')), idOf(state, 'a'))
    const pinnedA = state.tabs[0]
    state = openNote(state, 'c')
    expect(state.tabs.find((tab) => tab.id === pinnedA?.id)).toEqual(pinnedA as NoteTab)
    expect(paths(state)).toEqual(['a', 'c', 'b'])
    expect(shown(state)).toBe('c')
    state = openNote(activate(state, idOf(state, 'a')), 'b')
    expect(paths(state)).toEqual(['a', 'c', 'b'])
    expect(shown(state)).toBe('b')
    const onA = activate(state, idOf(state, 'a'))
    expect(openNote(onA, 'a')).toBe(onA)
  })

  test('closeOtherTabs keeps the pinned tabs and the named one', () => {
    let state = opened('a', 'b', 'c')
    state = closeOtherTabs(pin(state, idOf(state, 'a')), idOf(state, 'b'))
    expect(paths(state)).toEqual(['a', 'b'])
    expect(shown(state)).toBe('b')
    expect(state.closed).toEqual(['c'])
  })

  test('back and forward stop at the ends', () => {
    const state = openNote(openNote(EMPTY_TABS, 'a'), 'b')
    const first = back(state)
    expect(shown(first)).toBe('a')
    expect(back(first)).toBe(first)
    expect(shown(forward(first))).toBe('b')
    expect(forward(state)).toBe(state)
  })

  test('pruneTabs drops what no longer exists', () => {
    let state = opened('a', 'b')
    state = openNote(openNote(state, 'gone'), 'c')
    state = closeTab(openNote(state, 'gone', { newTab: true }), 'tab-1')
    const pruned = pruneTabs(state, (path) => path !== 'gone')
    expect(pruned.tabs.map((tab) => tab.history)).toEqual([['b', 'c']])
    expect(pruned.tabs[0]?.cursor).toBe(1)
    expect(shown(pruned)).toBe('c')
    expect(pruneTabs(pruned, () => true)).toBe(pruned)
  })
})
