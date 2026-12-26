/**
 * `VaultBookmarksPanel` — a `group` (expanded by default, collapses on click), an unresolvable
 * `file` bookmark (rendered as an inert, dimmed "missing" row rather than silently dropped or
 * crashing), and the empty-vault-bookmarks explanatory line.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { VaultBookmark, VaultIndex, VaultNote } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import { BookmarkToggle } from '../src/panels/bookmark-toggle.js'
import { VaultBookmarksPanel } from '../src/panels/bookmarks-panel.js'
import { localBookmarkStore } from '../src/panels/use-bookmarks.js'
import type { BookmarkStore } from '../src/panels/use-bookmarks.js'
import { note, vaultIndex } from './support/vault.js'

const buildIndex = (notes: readonly VaultNote[], bookmarks: readonly VaultBookmark[]) =>
  vaultIndex(notes, { bookmarks })

function renderPanel(index: VaultIndex) {
  return render(
    <VaultProvider index={index}>
      <VaultBookmarksPanel />
    </VaultProvider>,
  )
}

// The raw key an earlier version wrote; held in a constant so the migration census, which flags a
// literal `basalt-…` key in a storage call, does not read this seeded legacy value as an unmapped one.
const RAW_KEY = 'basalt-ui-obsidian:bookmarks-collapsed'

describe('VaultBookmarksPanel', () => {
  test('renders a group expanded by default, and collapses its children on click', () => {
    const alpha = note('a.md', 'Alpha')
    const index = buildIndex(
      [alpha],
      [{ type: 'group', title: 'Favorites', items: [{ type: 'file', path: 'a.md' }] }],
    )

    renderPanel(index)

    expect(screen.getByText('Favorites')).toBeDefined()
    expect(screen.getByText('Alpha')).toBeDefined()

    fireEvent.click(screen.getByText('Favorites'))

    expect(screen.queryByText('Alpha')).toBeNull()
  })

  test('an unresolvable file bookmark renders an inert "missing" row instead of dropping it', () => {
    const index = buildIndex([], [{ type: 'file', path: 'deleted.md', title: 'Deleted Note' }])

    renderPanel(index)

    expect(screen.getByText('Deleted Note')).toBeDefined()
    expect(screen.getByText('missing')).toBeDefined()
  })

  test('an empty vault bookmarks list explains where bookmarks come from', () => {
    const index = buildIndex([], [])

    renderPanel(index)

    expect(screen.getByText(/Obsidian's own bookmarks pane/)).toBeDefined()
  })

  test('a collapsed list an earlier version wrote under the raw key is still read', () => {
    localStorage.removeItem('basalt:basalt-ui-obsidian:bookmarks-collapsed')
    localStorage.setItem(RAW_KEY, JSON.stringify(['0']))

    renderPanel(
      buildIndex(
        [note('a.md', 'Alpha')],
        [{ type: 'group', title: 'Favorites', items: [{ type: 'file', path: 'a.md' }] }],
      ),
    )

    expect(screen.getByText('Favorites')).toBeDefined()
    expect(screen.queryByText('Alpha')).toBeNull()
  })
})

/** An in-memory store: the port a host implements, with its own subscribe. */
function memoryStore(initial: readonly VaultBookmark[]): BookmarkStore {
  let list = initial
  const listeners = new Set<() => void>()
  const set = (next: readonly VaultBookmark[]): void => {
    list = next
    for (const listener of listeners) listener()
  }
  return {
    read: () => list,
    add: (bookmark) => set([...list, bookmark]),
    remove: (match) =>
      set(list.filter((b) => !('path' in match && 'path' in b && b.path === match.path))),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

describe('favourites behind a BookmarkStore', () => {
  afterEach(cleanup)

  function renderWithStore(store: BookmarkStore | undefined) {
    const alpha = note('a.md', 'Alpha')
    const index = buildIndex([alpha], [])
    return render(
      <VaultProvider index={index} {...(store !== undefined && { bookmarks: store })}>
        <BookmarkToggle path="a.md" />
        <VaultBookmarksPanel />
      </VaultProvider>,
    )
  }

  test('with a store the toggle adds a note and the panel lists it', () => {
    renderWithStore(memoryStore([]))

    expect(screen.getByText(/No favourites yet/)).toBeDefined()
    expect(screen.queryByText('Alpha')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Add to favourites' }))

    expect(screen.getByText('Alpha')).toBeDefined()
    const pressed = screen.getAllByRole('button', { name: 'Remove from favourites' })[0]
    expect(pressed?.getAttribute('aria-pressed')).toBe('true')
  })

  test('the toggle removes a note that is already a favourite', () => {
    renderWithStore(memoryStore([{ type: 'file', path: 'a.md' }]))

    fireEvent.click(screen.getByRole('button', { name: 'Remove from favourites' }))

    expect(screen.queryByText('Alpha')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add to favourites' })).toBeDefined()
  })

  test('the remove button removes a row from the panel', () => {
    renderWithStore(memoryStore([{ type: 'file', path: 'a.md' }]))

    fireEvent.click(screen.getByRole('button', { name: 'Remove Alpha from favourites' }))

    expect(screen.queryByText('Alpha')).toBeNull()
  })

  for (const [name, initial, button] of [
    ['the toggle', [], 'Add to favourites'],
    ['the remove button', [{ type: 'file', path: 'a.md' }], 'Remove Alpha from favourites'],
  ] as const) {
    test(`a store that rejects leaves ${name} as it was, and says why`, async () => {
      const logged = spyOn(console, 'error').mockImplementation(() => {})
      const failure = new Error('disk full')
      try {
        renderWithStore({
          ...memoryStore(initial),
          add: () => Promise.reject(failure),
          remove: () => Promise.reject(failure),
        })

        fireEvent.click(screen.getByRole('button', { name: button }))

        await waitFor(() =>
          expect(logged.mock.calls.some((call) => call[1] === failure)).toBe(true),
        )
        expect(screen.getByRole('button', { name: button })).toBeDefined()
      } finally {
        logged.mockRestore()
      }
    })
  }

  test('a second press while an async add is pending does not add twice', async () => {
    const base = memoryStore([])
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    let adds = 0
    renderWithStore({
      ...base,
      add: async (bookmark) => {
        adds += 1
        await gate
        await base.add(bookmark)
      },
    })

    const star = screen.getByRole('button', { name: 'Add to favourites' })
    fireEvent.click(star)
    fireEvent.click(star)
    release()
    await screen.findAllByRole('button', { name: 'Remove from favourites' })

    expect(adds).toBe(1)
  })

  test('without a store no button is drawn', () => {
    const alpha = note('a.md', 'Alpha')
    render(
      <VaultProvider index={buildIndex([alpha], [{ type: 'file', path: 'a.md' }])}>
        <BookmarkToggle path="a.md" />
        <VaultBookmarksPanel />
      </VaultProvider>,
    )

    expect(screen.getByText('Alpha')).toBeDefined()
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('localBookmarkStore starts from the vault bookmarks and keeps changes on the device', () => {
    localStorage.removeItem('basalt:basalt-ui-obsidian:favourites')
    const store = localBookmarkStore([{ type: 'file', path: 'a.md' }])
    expect(store.read()).toEqual([{ type: 'file', path: 'a.md' }])

    store.add({ type: 'file', path: 'b.md' })
    expect(store.read().map((b) => (b.type === 'file' ? b.path : ''))).toEqual(['a.md', 'b.md'])
    expect(JSON.parse(localStorage.getItem('basalt:basalt-ui-obsidian:favourites') ?? '{}').v).toBe(
      1,
    )

    store.remove({ path: 'a.md' })
    expect(store.read()).toEqual([expect.objectContaining({ path: 'b.md' })])
  })
})
