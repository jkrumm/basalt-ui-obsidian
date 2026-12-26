import { describe, expect, mock, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'

import type { VaultGraph } from '../src/core/graph.js'
import {
  applyGraphOptions,
  DEFAULT_GRAPH_OPTIONS,
  GraphControls,
} from '../src/graph/graph-controls.js'
import type { GraphOptionsHandle } from '../src/graph/graph-controls.js'

const GRAPH: VaultGraph = {
  nodes: [
    { path: 'wiki/a.md', title: 'Alpha', folder: 'wiki', degree: 1, tags: ['x/y'] },
    { path: 'wiki/b.md', title: 'Bravo', folder: 'wiki', degree: 1, tags: [] },
    { path: 'Areas/c.md', title: 'Charlie', folder: 'Areas', degree: 1, tags: ['x'] },
    { path: 'z.md', title: 'Zulu', folder: '', degree: 0, tags: [] },
  ],
  edges: [
    { from: 'wiki/a.md', to: 'wiki/b.md', embed: false },
    { from: 'wiki/b.md', to: 'Areas/c.md', embed: false },
  ],
}

function handle(patch: Partial<GraphOptionsHandle['options']> = {}) {
  const change = mock((_patch: object) => {})
  const reset = mock(() => {})
  const controls: GraphOptionsHandle = {
    options: { ...DEFAULT_GRAPH_OPTIONS, ...patch },
    change,
    reset,
  }
  return { controls, change, reset }
}

describe('applyGraphOptions', () => {
  test('the defaults show the whole graph and highlight nothing', () => {
    const applied = applyGraphOptions(GRAPH, DEFAULT_GRAPH_OPTIONS)

    expect(applied.graph).toEqual(GRAPH)
    expect(applied.highlight).toBeUndefined()
    expect(applied.forces).toEqual({ center: 0.5, repel: 0.5, link: 0.5 })
    expect(applied.nodeScale).toBe(1)
    expect(applied.linkWidth).toBe(1)
  })

  test('a hidden folder and a chosen tag narrow the graph; the search marks titles among what is left', () => {
    const hidden = applyGraphOptions(GRAPH, { ...DEFAULT_GRAPH_OPTIONS, hiddenFolders: ['wiki'] })
    expect(hidden.graph.nodes.map((n) => n.path)).toEqual(['Areas/c.md', 'z.md'])

    const tagged = applyGraphOptions(GRAPH, { ...DEFAULT_GRAPH_OPTIONS, tags: ['x'] })
    expect(tagged.graph.nodes.map((n) => n.path)).toEqual(['wiki/a.md', 'Areas/c.md'])

    const searched = applyGraphOptions(GRAPH, {
      ...DEFAULT_GRAPH_OPTIONS,
      hiddenFolders: ['Areas'],
      query: 'a',
    })
    expect([...(searched.highlight ?? [])]).toEqual(['wiki/a.md', 'wiki/b.md'])
  })

  test('a stored tag no note carries is ignored: the whole graph shows and the tag stays chosen', () => {
    const options = { ...DEFAULT_GRAPH_OPTIONS, tags: ['gone'] }

    expect(applyGraphOptions(GRAPH, options).graph).toEqual(GRAPH)
    expect(options.tags).toEqual(['gone'])

    const mixed = applyGraphOptions(GRAPH, { ...DEFAULT_GRAPH_OPTIONS, tags: ['gone', 'x'] })
    expect(mixed.graph.nodes.map((n) => n.path)).toEqual(['wiki/a.md', 'Areas/c.md'])
  })
})

describe('GraphControls', () => {
  test('lists every folder, the vault root included, and the tags with the ones above them', () => {
    render(<GraphControls graph={GRAPH} controls={handle().controls} />)

    expect(screen.getByText('wiki')).toBeTruthy()
    expect(screen.getByText('Areas')).toBeTruthy()
    expect(screen.getByText('Vault root')).toBeTruthy()
    expect(screen.getByText('x')).toBeTruthy()
    expect(screen.getByText('x/y')).toBeTruthy()
  })

  test('unchecking a folder hides it; checking a tag picks it', () => {
    const { controls, change } = handle()
    render(<GraphControls graph={GRAPH} controls={controls} />)

    const boxes = screen.getAllByRole('checkbox')
    // Folders first (wiki, Areas, root by size then name), then the tags.
    fireEvent.click(boxes[0]!)
    expect(change).toHaveBeenLastCalledWith({ hiddenFolders: ['wiki'] })
    fireEvent.click(boxes[3]!)
    expect(change).toHaveBeenLastCalledWith({ tags: ['x'] })
  })

  test('the depth slider shows for a local graph only', () => {
    const first = render(<GraphControls graph={GRAPH} controls={handle().controls} />)
    expect(screen.queryByRole('slider', { name: 'Depth' })).toBeNull()
    expect(screen.getByRole('slider', { name: 'Repel force' })).toBeTruthy()
    first.unmount()

    render(<GraphControls graph={GRAPH} controls={handle().controls} local />)
    expect(screen.getByRole('slider', { name: 'Depth' })).toBeTruthy()
  })

  test('typing in the search and pressing reset report to the handle', () => {
    const { controls, change, reset } = handle()
    render(<GraphControls graph={GRAPH} controls={controls} />)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search titles' }), {
      target: { value: 'alp' },
    })
    expect(change).toHaveBeenLastCalledWith({ query: 'alp' })

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(reset).toHaveBeenCalledTimes(1)
  })
})
