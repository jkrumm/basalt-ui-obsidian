import { afterEach, describe, expect, mock, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'

import type { VaultGraph as GraphData } from '../src/core/graph.js'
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

  test('an empty graph renders the canvas and no list', () => {
    render(<VaultGraph graph={{ nodes: [], edges: [] }} />)

    expect(screen.getByRole('img', { name: 'Note graph: 0 notes, 0 links' })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})
