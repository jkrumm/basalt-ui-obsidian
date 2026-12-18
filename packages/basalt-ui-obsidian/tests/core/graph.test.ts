import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  graphFolders,
  graphOf,
  layoutGraph,
  localGraph,
  neighboursOf,
  simulateGraph,
} from '../../src/core/graph.js'
import type { VaultGraph } from '../../src/core/graph.js'
import { readVault } from '../../src/core/vault-reader.js'
import type { VaultIndex } from '../../src/core/types.js'

async function writeNote(root: string, relPath: string, content: string): Promise<void> {
  const absPath = join(root, relPath)
  await mkdir(join(absPath, '..'), { recursive: true })
  await writeFile(absPath, content, 'utf8')
}

/**
 * hub -> a, b (and an embed of c), a -> b, b -> hub, c -> d, d -> e, a link to nothing, a link to
 * itself, a second link hub -> a, and two orphans, one of them in a folder to exclude.
 */
async function fixture(root: string): Promise<VaultIndex> {
  await writeNote(
    root,
    'wiki/hub.md',
    '---\ntitle: Hub\n---\n[[a]] [[b]] ![[c]] [[a|again]] [[missing]] [[hub]]',
  )
  await writeNote(root, 'wiki/a.md', '[[b]]')
  await writeNote(root, 'wiki/b.md', '[[hub]]')
  await writeNote(root, 'Areas/c.md', '[[d]]')
  await writeNote(root, 'Areas/d.md', '[[e]]')
  await writeNote(root, 'Areas/e.md', 'leaf')
  await writeNote(root, 'root.md', 'at the vault root')
  await writeNote(root, 'Templates/t.md', '[[hub]] and [[a]]')
  return readVault(root)
}

describe('graphOf', () => {
  let root: string
  let index: VaultIndex

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ovc-graph-'))
    index = await fixture(root)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test('counts nodes and edges, dropping dead links, self links and duplicates', () => {
    const graph = graphOf(index)

    expect(graph.nodes.map((n) => n.path)).toEqual([
      'Areas/c.md',
      'Areas/d.md',
      'Areas/e.md',
      'Templates/t.md',
      'root.md',
      'wiki/a.md',
      'wiki/b.md',
      'wiki/hub.md',
    ])
    expect(graph.edges.map((e) => `${e.from}>${e.to}`)).toEqual([
      'Areas/c.md>Areas/d.md',
      'Areas/d.md>Areas/e.md',
      'Templates/t.md>wiki/a.md',
      'Templates/t.md>wiki/hub.md',
      'wiki/a.md>wiki/b.md',
      'wiki/b.md>wiki/hub.md',
      'wiki/hub.md>Areas/c.md',
      'wiki/hub.md>wiki/a.md',
      'wiki/hub.md>wiki/b.md',
    ])
  })

  test('marks an edge made only of embeds', () => {
    const graph = graphOf(index)

    expect(graph.edges.find((e) => e.to === 'Areas/c.md')?.embed).toBe(true)
    expect(graph.edges.find((e) => e.to === 'wiki/a.md' && e.from === 'wiki/hub.md')?.embed).toBe(
      false,
    )
  })

  test('degree counts distinct neighbours, either direction', () => {
    const byPath = new Map(graphOf(index).nodes.map((n) => [n.path, n]))

    expect(byPath.get('wiki/hub.md')?.degree).toBe(4) // a, b, c, t
    expect(byPath.get('wiki/b.md')?.degree).toBe(2) // hub, a
    expect(byPath.get('root.md')?.degree).toBe(0)
  })

  test('gives title and top folder', () => {
    const byPath = new Map(graphOf(index).nodes.map((n) => [n.path, n]))

    expect(byPath.get('wiki/hub.md')).toMatchObject({ title: 'Hub', folder: 'wiki' })
    expect(byPath.get('root.md')?.folder).toBe('')
  })

  test('an excluded folder drops its notes and every link to or from them', () => {
    const graph = graphOf(index, { exclude: ['Templates/'] })

    expect(graph.nodes).toHaveLength(7)
    expect(graph.nodes.some((n) => n.path.startsWith('Templates/'))).toBe(false)
    expect(graph.edges).toHaveLength(7)
    expect(
      graph.edges.some((e) => e.from.startsWith('Templates/') || e.to.startsWith('Templates/')),
    ).toBe(false)
    expect(graph.nodes.find((n) => n.path === 'wiki/hub.md')?.degree).toBe(3)
  })

  test('an exact path excludes one note and a folder prefix is not a substring match', () => {
    expect(graphOf(index, { exclude: ['root.md'] }).nodes).toHaveLength(7)
    expect(graphOf(index, { exclude: ['Area/'] }).nodes).toHaveLength(8)
  })

  test("orders folders by size, then by name (the vault root, '', first)", () => {
    expect(graphFolders(graphOf(index))).toEqual(['Areas', 'wiki', '', 'Templates'])
  })

  test('keeps a given order when the graph narrows, and deals the unlisted folders after it', () => {
    const whole = graphFolders(graphOf(index))
    const narrowed = graphOf(index, { exclude: ['Areas/'] })

    expect(graphFolders(narrowed, whole)).toEqual([...whole])
    expect(graphFolders(narrowed, ['Templates'])).toEqual(['Templates', 'wiki', ''])
  })

  test('is deterministic', () => {
    expect(graphOf(index)).toEqual(graphOf(index))
  })
})

describe('localGraph', () => {
  const graph: VaultGraph = {
    nodes: ['a', 'b', 'c', 'd', 'e'].map((p) => ({ path: p, title: p, folder: '', degree: 1 })),
    edges: [
      { from: 'a', to: 'b', embed: false },
      { from: 'c', to: 'b', embed: false },
      { from: 'c', to: 'd', embed: false },
      { from: 'd', to: 'e', embed: false },
    ],
  }

  test('depth 1 holds the note and only its direct neighbours, either direction', () => {
    const local = localGraph(graph, 'b', 1)

    expect(local.nodes.map((n) => n.path)).toEqual(['a', 'b', 'c'])
    expect(local.edges).toHaveLength(2)
  })

  test('depth 2 reaches neighbours of neighbours', () => {
    const local = localGraph(graph, 'b', 2)

    expect(local.nodes.map((n) => n.path)).toEqual(['a', 'b', 'c', 'd'])
    expect(local.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>b', 'c>b', 'c>d'])
  })

  test('keeps the whole-graph degree and gives an empty graph for an unknown note', () => {
    expect(localGraph(graph, 'b', 1).nodes[0]?.degree).toBe(1)
    expect(localGraph(graph, 'nope')).toEqual({ nodes: [], edges: [] })
  })

  test('neighboursOf lists the linked notes by title', () => {
    expect(neighboursOf(graph, 'b').map((n) => n.path)).toEqual(['a', 'c'])
    expect(neighboursOf(graph, 'zzz')).toEqual([])
  })
})

describe('layout', () => {
  const graph: VaultGraph = {
    nodes: Array.from({ length: 40 }, (_, i) => ({
      path: `n${String(i).padStart(2, '0')}.md`,
      title: `n${i}`,
      folder: '',
      degree: 2,
    })),
    edges: Array.from({ length: 60 }, (_, i) => ({
      from: `n${String(i % 40).padStart(2, '0')}.md`,
      to: `n${String((i * 7 + 3) % 40).padStart(2, '0')}.md`,
      embed: false,
    })).filter((e) => e.from !== e.to),
  }

  test('the same graph and seed settle on the same positions', () => {
    const first = layoutGraph(graph, { seed: 7 })
    const second = layoutGraph(graph, { seed: 7 })

    expect(first).toHaveLength(40)
    expect(second).toEqual(first)
    expect(first.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  })

  test('the default seed is stable and a different seed gives a different picture', () => {
    expect(layoutGraph(graph)).toEqual(layoutGraph(graph, { seed: 1 }))
    expect(layoutGraph(graph, { seed: 2 })).not.toEqual(layoutGraph(graph, { seed: 1 }))
  })

  test('ticking by hand in small steps ends where layoutGraph ends', () => {
    const simulation = simulateGraph(graph)
    while (simulation.tick(3)) {
      // until it rests
    }

    expect(simulation.points.map(({ x, y }) => ({ x, y }))).toEqual(layoutGraph(graph))
    expect(simulation.tick()).toBe(false)
  })

  test('an empty graph and a single node lay out without error', () => {
    expect(layoutGraph({ nodes: [], edges: [] })).toEqual([])
    expect(layoutGraph({ nodes: [graph.nodes[0]!], edges: [] })).toHaveLength(1)
  })
})
