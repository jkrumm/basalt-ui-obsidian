import { afterEach, describe, expect, mock, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'

import type { VaultGraph as GraphData } from '../src/core/graph.js'
import { folderShape } from '../src/graph/folder-mark.js'
import { FOLDER_TONES } from '../src/graph/folder-tone.js'
import { VaultGraph } from '../src/graph/vault-graph.js'

/** hub links a, b and c; c links d; z is alone. */
const GRAPH: GraphData = {
  nodes: [
    { path: 'wiki/a.md', title: 'Alpha', folder: 'wiki', degree: 1 },
    { path: 'wiki/b.md', title: 'Bravo', folder: 'wiki', degree: 1 },
    { path: 'Areas/c.md', title: 'Charlie', folder: 'Areas', degree: 2 },
    { path: 'Areas/d.md', title: 'Delta', folder: 'Areas', degree: 1 },
    { path: 'wiki/hub.md', title: 'Hub', folder: 'wiki', degree: 3 },
    { path: 'z.md', title: 'Zulu', folder: '', degree: 0 },
  ],
  edges: [
    { from: 'wiki/hub.md', to: 'wiki/a.md', embed: false },
    { from: 'wiki/hub.md', to: 'wiki/b.md', embed: false },
    { from: 'wiki/hub.md', to: 'Areas/c.md', embed: true },
    { from: 'Areas/c.md', to: 'Areas/d.md', embed: false },
  ],
}

function stubMotion(reduce: boolean) {
  const original = window.matchMedia
  window.matchMedia = ((query: string) =>
    ({
      matches: reduce && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList) as typeof window.matchMedia
  return () => {
    window.matchMedia = original
  }
}

describe('VaultGraph', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  test('names the picture and counts what it draws', () => {
    render(<VaultGraph graph={GRAPH} />)

    expect(screen.getByRole('img', { name: 'Note graph: 6 notes, 4 links' })).toBeTruthy()
  })

  test('the neighbour list is a real list of the busiest note until another is active', () => {
    render(<VaultGraph graph={GRAPH} onOpen={() => {}} />)

    const nav = screen.getByRole('navigation', { name: 'Notes linked with Hub' })
    const names = [...nav.querySelectorAll('li')].map((li) => li.textContent)
    expect(names).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })

  test("with focus and depth 1 only the note and its neighbours are drawn, and the list is the note's", () => {
    render(<VaultGraph graph={GRAPH} focus="Areas/c.md" depth={1} onOpen={() => {}} />)

    expect(screen.getByRole('img', { name: 'Note graph: 3 notes, 2 links' })).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Notes linked with Charlie' })
    expect([...nav.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Delta', 'Hub'])
  })

  test('depth 2 reaches one link further', () => {
    render(<VaultGraph graph={GRAPH} focus="Areas/d.md" depth={2} />)

    expect(screen.getByRole('img', { name: 'Note graph: 3 notes, 2 links' })).toBeTruthy()
  })

  test('depth 3 draws the third ring', () => {
    const view = (depth: 1 | 2 | 3) =>
      render(<VaultGraph graph={GRAPH} focus="wiki/a.md" depth={depth} />)
    const first = view(2)
    expect(screen.getByRole('img', { name: 'Note graph: 4 notes, 3 links' })).toBeTruthy()
    first.unmount()

    view(3)
    expect(screen.getByRole('img', { name: 'Note graph: 5 notes, 4 links' })).toBeTruthy()
  })

  test('highlight adds the count to the label, and none leaves it as it was', () => {
    const lit = new Set(['wiki/a.md', 'wiki/b.md', 'Areas/c.md'])
    const first = render(<VaultGraph graph={GRAPH} highlight={lit} />)
    expect(
      screen.getByRole('img', { name: 'Note graph: 6 notes, 4 links, 3 highlighted' }),
    ).toBeTruthy()
    first.unmount()

    render(<VaultGraph graph={GRAPH} highlight={new Set(['nowhere.md'])} />)
    expect(
      screen.getByRole('img', { name: 'Note graph: 6 notes, 4 links, 0 highlighted' }),
    ).toBeTruthy()
  })

  describe('pressing a note', () => {
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }
    let restoreRect: (() => void) | undefined
    afterEach(() => restoreRect?.())

    /** A canvas of 400 x 300 with the layout settled; returns where a press opens a note. */
    function setup(extra: { draggable?: boolean } = {}) {
      restore = stubMotion(true)
      const original = HTMLElement.prototype.getBoundingClientRect
      HTMLElement.prototype.getBoundingClientRect = () => rect as DOMRect
      restoreRect = () => {
        HTMLElement.prototype.getBoundingClientRect = original
      }
      const onOpen = mock((_path: string) => {})
      render(<VaultGraph graph={GRAPH} onOpen={onOpen} {...extra} />)
      const canvas = screen.getByRole('img')
      const press = (from: { x: number; y: number }, to: { x: number; y: number }) => {
        fireEvent.pointerDown(canvas, { clientX: from.x, clientY: from.y, pointerId: 1 })
        fireEvent.pointerMove(canvas, { clientX: to.x, clientY: to.y, pointerId: 1 })
        fireEvent.pointerUp(canvas, { clientX: to.x, clientY: to.y, pointerId: 1 })
      }
      // Press everywhere on a grid until a note opens: that is where a note is.
      let at: { x: number; y: number } | undefined
      for (let x = 0; x <= 400 && at === undefined; x += 4) {
        for (let y = 0; y <= 300 && at === undefined; y += 4) {
          press({ x, y }, { x, y })
          if (onOpen.mock.calls.length > 0) at = { x, y }
        }
      }
      if (at === undefined) throw new Error('no note found on the canvas')
      onOpen.mockClear()
      return { onOpen, press, at }
    }

    test('a press that travels 2 px calls onOpen', () => {
      const { onOpen, press, at } = setup()

      press(at, { x: at.x + 2, y: at.y })

      expect(onOpen).toHaveBeenCalledTimes(1)
    })

    test('only the primary button opens a note', () => {
      const { onOpen, at } = setup()
      const canvas = screen.getByRole('img')

      for (const button of [1, 2]) {
        const init = { clientX: at.x, clientY: at.y, pointerId: 1, button }
        fireEvent.pointerDown(canvas, init)
        fireEvent.pointerUp(canvas, init)
      }

      expect(onOpen).not.toHaveBeenCalled()
    })

    test('a cancelled touch opens nothing', () => {
      const { onOpen, at } = setup()
      const canvas = screen.getByRole('img')
      const init = { clientX: at.x, clientY: at.y, pointerId: 1 }

      fireEvent.pointerDown(canvas, init)
      fireEvent.pointerCancel(canvas, init)

      expect(onOpen).not.toHaveBeenCalled()
    })

    test('a second finger neither opens a note nor ends the first press', () => {
      const { onOpen, at } = setup()
      const canvas = screen.getByRole('img')
      const first = { clientX: at.x, clientY: at.y, pointerId: 1 }
      const second = { clientX: at.x, clientY: at.y, pointerId: 2 }

      fireEvent.pointerDown(canvas, first)
      fireEvent.pointerDown(canvas, second)
      fireEvent.pointerUp(canvas, second)
      expect(onOpen).not.toHaveBeenCalled()

      fireEvent.pointerUp(canvas, first)
      expect(onOpen).toHaveBeenCalledTimes(1)
    })

    test('a press that travels 20 px does not', () => {
      const { onOpen, press, at } = setup()

      press(at, { x: at.x + 20, y: at.y })

      expect(onOpen).not.toHaveBeenCalled()
    })

    test('with draggable off, a drag from a note pans the picture', () => {
      const { onOpen, press, at } = setup({ draggable: false })
      press(at, at)
      const first = onOpen.mock.calls[0]?.[0]
      // A second note, B: the first place on the grid that opens a different one.
      let b: { x: number; y: number } | undefined
      for (let x = 0; x <= 400 && b === undefined; x += 4) {
        for (let y = 0; y <= 300 && b === undefined; y += 4) {
          onOpen.mockClear()
          press({ x, y }, { x, y })
          const path = onOpen.mock.calls[0]?.[0]
          if (path !== undefined && path !== first) b = { x, y }
        }
      }
      if (b === undefined) throw new Error('no second note on the canvas')
      const second = onOpen.mock.calls[0]?.[0]

      onOpen.mockClear()
      press(at, { x: at.x + 100, y: at.y })
      expect(onOpen).not.toHaveBeenCalled()

      // B moves only on a pan: it is now 100 px to the right.
      press({ x: b.x + 100, y: b.y }, { x: b.x + 100, y: b.y })
      expect(onOpen.mock.calls).toEqual([[second!]])
    })
  })

  test('focusing an entry keeps the list, and the entry, in place; its button opens the note', () => {
    const onOpen = mock((_path: string) => {})
    render(<VaultGraph graph={GRAPH} onOpen={onOpen} />)

    const charlie = screen.getByRole('button', { name: 'Charlie' })
    fireEvent.focus(charlie)
    expect(screen.getByRole('navigation', { name: 'Notes linked with Hub' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Charlie' })).toBe(charlie)

    fireEvent.click(charlie)
    expect(onOpen).toHaveBeenCalledWith('Areas/c.md')
  })

  test('the pointer sweeping the canvas swaps the list, except while focus is inside it', () => {
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = () => rect as DOMRect
    try {
      render(<VaultGraph graph={GRAPH} onOpen={() => {}} />)
      const canvas = screen.getByRole('img')
      const label = () => screen.getByRole('navigation').getAttribute('aria-label')
      const sweep = () => {
        const seen = new Set<string | null>()
        for (let x = 0; x <= 400; x += 8) {
          for (let y = 0; y <= 300; y += 8) {
            fireEvent.pointerMove(canvas, { clientX: x, clientY: y })
            seen.add(label())
          }
        }
        return seen
      }

      // Control: with nothing focused, the sweep passes over notes and the list follows.
      expect(sweep().size).toBeGreaterThan(1)
      fireEvent.pointerLeave(canvas)

      fireEvent.focus(screen.getByRole('button', { name: 'Charlie' }))
      expect(sweep()).toEqual(new Set(['Notes linked with Hub']))
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  test('without onOpen the list names notes but offers no button', () => {
    render(<VaultGraph graph={GRAPH} />)

    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.getByText('Alpha')).toBeTruthy()
  })

  test('with reduced motion it mounts and paints without scheduling an animation', () => {
    restore = stubMotion(true)
    const frames = mock((_cb: FrameRequestCallback) => 0)
    const original = window.requestAnimationFrame
    window.requestAnimationFrame = frames as unknown as typeof window.requestAnimationFrame
    try {
      render(<VaultGraph graph={GRAPH} />)
      expect(frames).not.toHaveBeenCalled()
    } finally {
      window.requestAnimationFrame = original
    }
  })

  test('the key gives every folder its own shape, the vault root a ring', () => {
    render(<VaultGraph graph={GRAPH} />)

    const key = screen.getByRole('list', { name: 'Folder marks' })
    const marks = [...key.querySelectorAll('li')].map((li) => [
      li.textContent,
      li.querySelector('svg')?.getAttribute('data-shape'),
    ])
    expect(marks).toEqual([
      ['wiki', 'circle'],
      ['Areas', 'square'],
      ['Vault root', 'ring'],
    ])
  })

  test('every folder tone has a shape of its own', () => {
    const shapes = Array.from({ length: FOLDER_TONES }, (_, i) => folderShape(i + 1))

    expect(new Set([...shapes, folderShape(undefined)]).size).toBe(FOLDER_TONES + 1)
  })

  test('an empty graph renders the canvas and no list', () => {
    render(<VaultGraph graph={{ nodes: [], edges: [] }} />)

    expect(screen.getByRole('img', { name: 'Note graph: 0 notes, 0 links' })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})
