import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { activate, EMPTY_TABS, openNote, tabPath } from '../src/core/tabs.js'
import type { TabsState } from '../src/core/tabs.js'
import { VaultProvider } from '../src/context.js'
import { NoteTabs } from '../src/tabs/note-tabs.js'
import { useNoteTabs } from '../src/tabs/use-note-tabs.js'
import type { TabsStore } from '../src/tabs/use-note-tabs.js'
import { note, vaultIndex } from './support/vault.js'

const notes = [note('a.md', 'Alpha'), note('b.md', 'Beta')]
const index = vaultIndex(notes)

function memoryStore(initial: TabsState): TabsStore {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    read: () => state,
    write: (next) => {
      state = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function restored(...paths: string[]): TabsStore {
  return memoryStore(
    paths.reduce((state, path) => openNote(state, path, { newTab: true }), EMPTY_TABS),
  )
}

/** The reader as a host wires it: `onOpen` changes the note on screen. */
function Reader({ store, start }: { readonly store: TabsStore; readonly start: string }) {
  const [path, setPath] = useState(start)
  return (
    <VaultProvider index={index}>
      <NoteTabs activePath={path} onOpen={setPath} store={store} />
      <p data-testid="shown">{path}</p>
    </VaultProvider>
  )
}

const labels = (): (string | null)[] => screen.queryAllByRole('tab').map((tab) => tab.textContent)
const shown = (): string | null => screen.getByTestId('shown').textContent
const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('NoteTabs', () => {
  test('labels are titles', () => {
    render(<Reader store={restored('a.md', 'b.md')} start="b.md" />)
    expect(labels()).toEqual(['Alpha', 'Beta'])
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Beta')
  })

  test('the close button removes a tab and shows its neighbour', () => {
    render(<Reader store={restored('a.md', 'b.md')} start="b.md" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement)
    expect(labels()).toEqual(['Alpha'])
    expect(shown()).toBe('a.md')
  })

  test('closing the last tab does not record the note again, and reopen brings it back', () => {
    render(<Reader store={memoryStore(EMPTY_TABS)} start="a.md" />)
    press('Close')
    expect(labels()).toEqual([])
    press('Reopen closed tab')
    expect(labels()).toEqual(['Alpha'])
  })

  test('a restored store drops the tab of a deleted note', () => {
    render(<Reader store={restored('a.md', 'gone.md')} start="a.md" />)
    expect(labels()).toEqual(['Alpha'])
  })

  test('opening a note the reader was not on keeps a stored tab whose note is gone', () => {
    const store = restored('gone.md', 'b.md')
    render(<Reader store={store} start="a.md" />)
    expect(store.read().tabs.map((tab) => tabPath(tab))).toEqual(['gone.md', 'a.md'])
  })

  test('a note shown before the index lists it gets its tab once it does', () => {
    const store = memoryStore(EMPTY_TABS)
    const reader = (listed: typeof index) => (
      <VaultProvider index={listed}>
        <NoteTabs activePath="b.md" onOpen={() => {}} store={store} />
      </VaultProvider>
    )
    const view = render(reader(vaultIndex(notes.slice(0, 1))))
    expect(labels()).toEqual([])

    view.rerender(reader(index))

    expect(labels()).toEqual(['Beta'])
  })

  test('a route change pushes onto the tab, and back and forward walk it', () => {
    const store = restored('a.md')
    const view = render(
      <VaultProvider index={index}>
        <NoteTabs activePath="a.md" onOpen={() => {}} store={store} />
      </VaultProvider>,
    )
    view.unmount()
    render(<Reader store={store} start="b.md" />)
    expect(labels()).toEqual(['Beta'])
    press('Back')
    expect(shown()).toBe('a.md')
    press('Forward')
    expect(shown()).toBe('b.md')
  })

  test("a stored tab whose note the index does not list stays stored through the reader's actions", () => {
    const store = restored('a.md', 'gone.md', 'b.md')
    render(
      <VaultProvider index={index}>
        <Probe store={store} start="b.md" />
      </VaultProvider>,
    )
    const stored = (): string[] => store.read().tabs.map((tab) => tabPath(tab))

    press('close shown')
    expect(shown()).toBe('a.md')
    expect(stored()).toEqual(['a.md', 'gone.md'])

    press('reopen')
    expect(shown()).toBe('b.md')
    expect(stored()).toEqual(['a.md', 'gone.md', 'b.md'])

    press('close others')
    expect(shown()).toBe('a.md')
    expect(stored()).toEqual(['a.md', 'gone.md'])

    press('open b')
    expect(shown()).toBe('b.md')
    expect(stored()).toEqual(['b.md', 'gone.md'])

    press('back')
    expect(shown()).toBe('a.md')
    expect(stored()).toEqual(['a.md', 'gone.md'])
  })

  test('a stored tab keeps its place after the tab before it closes', () => {
    const store = memoryStore(
      activate(
        ['a.md', 'gone.md', 'b.md'].reduce(
          (state, path) => openNote(state, path, { newTab: true }),
          EMPTY_TABS,
        ),
        'tab-1',
      ),
    )
    render(
      <VaultProvider index={index}>
        <Probe store={store} start="a.md" />
      </VaultProvider>,
    )

    press('close shown')

    expect(shown()).toBe('b.md')
    expect(store.read().tabs.map((tab) => tabPath(tab))).toEqual(['gone.md', 'b.md'])
  })
})

/** The hook's own actions, one button each: the strip reaches some of them only from a menu. */
function Probe({ store, start }: { readonly store: TabsStore; readonly start: string }) {
  const [path, setPath] = useState(start)
  const tabs = useNoteTabs({ activePath: path, onOpen: setPath, store })
  return (
    <>
      <p data-testid="shown">{path}</p>
      <button onClick={() => tabs.close(tabs.activeId)}>close shown</button>
      <button onClick={() => tabs.closeOthers(tabs.tabs[0]?.id ?? '')}>close others</button>
      <button onClick={() => tabs.back()}>back</button>
      <button onClick={() => tabs.reopen()}>reopen</button>
      <button onClick={() => tabs.open('b.md')}>open b</button>
    </>
  )
}
