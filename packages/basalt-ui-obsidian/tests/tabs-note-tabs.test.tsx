import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { EMPTY_TABS, openNote } from '../src/core/tabs.js'
import type { TabsState } from '../src/core/tabs.js'
import type { VaultIndex, VaultNote } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import { NoteTabs } from '../src/tabs/note-tabs.js'
import type { TabsStore } from '../src/tabs/use-note-tabs.js'

function note(path: string, title: string): VaultNote {
  return {
    path,
    slug: path.slice(0, -3),
    basename: path.slice(0, -3),
    title,
    frontmatter: {},
    body: '',
    headings: [],
    links: [],
    tags: [],
    mtime: 0,
  }
}

const notes = [note('a.md', 'Alpha'), note('b.md', 'Beta')]
const index: VaultIndex = {
  notes,
  byPath: new Map(notes.map((n) => [n.path, n])),
  bySlug: new Map(notes.map((n) => [n.slug, n])),
  backlinks: new Map(),
  tags: new Map(),
  tree: { name: '', path: '', kind: 'folder', children: [] },
  bookmarks: [],
  resolve: () => undefined,
}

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
})
