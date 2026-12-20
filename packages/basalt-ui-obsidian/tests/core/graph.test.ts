import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  filterGraph,
  findNodes,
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

describe('filterGraph', () => {
  const node = (path: string, tags?: readonly string[]) => ({
    path,
    title: path,
    folder: path.includes('/') ? path.slice(0, path.indexOf('/')) : '',
    degree: 1,
    ...(tags === undefined ? {} : { tags }),
  })
  const edge = (from: string, to: string) => ({ from, to, embed: false })
  const graph: VaultGraph = {
    nodes: [
      node('wiki/a.md', ['a']),
      node('wiki/b.md', ['a/b']),
      node('Areas/c.md', ['ab']),
      node('Areas/d.md', ['#a/b/c']),
      node('root.md'),
    ],
    edges: [
      edge('wiki/a.md', 'wiki/b.md'),
      edge('wiki/b.md', 'Areas/c.md'),
      edge('Areas/c.md', 'Areas/d.md'),
    ],
  }

  test('filterGraph keeps a folder and drops edges to the others', () => {
    const kept = filterGraph(graph, { folders: ['wiki'] })

    expect(kept.nodes.map((n) => n.path)).toEqual(['wiki/a.md', 'wiki/b.md'])
    expect(kept.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['wiki/a.md>wiki/b.md'])
    expect(kept.nodes.every((n) => n.degree === 1)).toBe(true)
  })

  test('the vault root is the folder named by an empty string', () => {
    expect(filterGraph(graph, { folders: [''] }).nodes.map((n) => n.path)).toEqual(['root.md'])
  })

  test('a tag keeps the tags below it', () => {
    const kept = filterGraph(graph, { tags: ['a'] })

    // 'a' keeps 'a', 'a/b' and '#a/b/c', not 'ab'; a note without tags is dropped.
    expect(kept.nodes.map((n) => n.path)).toEqual(['wiki/a.md', 'wiki/b.md', 'Areas/d.md'])
    expect(filterGraph(graph, { tags: ['#a/b'] }).nodes.map((n) => n.path)).toEqual([
      'wiki/b.md',
      'Areas/d.md',
    ])
  })

  test('folders and tags must both pass; no filter keeps everything', () => {
    expect(
      filterGraph(graph, { folders: ['Areas'], tags: ['a'] }).nodes.map((n) => n.path),
    ).toEqual(['Areas/d.md'])
    expect(filterGraph(graph, {})).toBe(graph)
  })
})

describe('findNodes', () => {
  const graph: VaultGraph = {
    nodes: [
      { path: 'a.md', title: 'Graph theory', folder: '', degree: 0 },
      { path: 'b.md', title: 'Photography', folder: '', degree: 0 },
      { path: 'c.md', title: 'Notes', folder: '', degree: 0 },
    ],
    edges: [],
  }

  test('findNodes matches titles', () => {
    expect(findNodes(graph, 'GRAPH')).toEqual(['a.md', 'b.md'])
    expect(findNodes(graph, 'theory')).toEqual(['a.md'])
    expect(findNodes(graph, 'zzz')).toEqual([])
  })

  test('an empty query matches nothing', () => {
    expect(findNodes(graph, '')).toEqual([])
    expect(findNodes(graph, '  ')).toEqual([])
  })
})

describe('localGraph depth', () => {
  const chain: VaultGraph = {
    nodes: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((path) => ({
      path,
      title: path,
      folder: '',
      degree: 2,
    })),
    edges: ['ab', 'bc', 'cd', 'de', 'ef', 'fg'].map((pair) => ({
      from: pair[0]!,
      to: pair[1]!,
      embed: false,
    })),
  }

  test('reaches one link further per step, up to 5', () => {
    const reach = (depth: number) => localGraph(chain, 'a', depth).nodes.length
    expect([1, 2, 3, 4, 5].map(reach)).toEqual([2, 3, 4, 5, 6])
  })

  test('a depth outside 1 to 5 is clamped', () => {
    expect(localGraph(chain, 'a', 9).nodes).toHaveLength(6)
    expect(localGraph(chain, 'a', 0).nodes).toHaveLength(2)
  })
})

describe('graphOf tags', () => {
  test('carries the tags of each note', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ovc-graph-tags-'))
    try {
      await writeNote(root, 'a.md', '---\ntags: [x, y/z]\n---\nbody')
      await writeNote(root, 'b.md', 'no tags')
      const byPath = new Map(graphOf(await readVault(root)).nodes.map((n) => [n.path, n]))

      expect(byPath.get('a.md')?.tags).toEqual(['x', 'y/z'])
      expect(byPath.get('b.md')?.tags).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('forces and pinning', () => {
  const graph: VaultGraph = {
    nodes: ['a', 'b', 'c', 'd', 'e'].map((path, i) => ({
      path,
      title: path,
      folder: '',
      degree: [1, 3, 2, 1, 1][i] ?? 0,
    })),
    edges: [
      ['b', 'a'],
      ['b', 'c'],
      ['b', 'e'],
      ['c', 'd'],
    ].map(([from, to]) => ({ from: from!, to: to!, embed: false })),
  }

  test('default forces leave the layout unchanged', () => {
    const fixed = layoutGraph(graph).map(({ x, y }) => [x.toFixed(6), y.toFixed(6)])

    // Positions of this graph before the forces were options (constants in the layout).
    expect(fixed).toEqual([
      ['-8.997290', '-6.289472'],
      ['13.910977', '23.352302'],
      ['26.214970', '-15.072116'],
      ['-7.986549', '-38.988415'],
      ['-23.138614', '36.999797'],
    ])
    expect(layoutGraph(graph, { forces: { center: 0.5, repel: 0.5, link: 0.5 } })).toEqual(
      layoutGraph(graph),
    )
  })

  test('the forces move the picture the way they say', () => {
    const spread = (points: readonly { x: number; y: number }[]) =>
      Math.max(...points.map((p) => Math.hypot(p.x, p.y)))
    const base = spread(layoutGraph(graph))

    expect(spread(layoutGraph(graph, { forces: { repel: 1 } }))).toBeGreaterThan(base)
    expect(spread(layoutGraph(graph, { forces: { center: 1 } }))).toBeLessThan(base)
    expect(spread(layoutGraph(graph, { forces: { link: 1 } }))).toBeGreaterThan(base)
  })

  test('a pinned node stays put while the others settle', () => {
    const simulation = simulateGraph(graph)
    simulation.tick(20)
    simulation.pin(1, 500, -300)
    while (simulation.tick(25)) {
      // until it rests
    }

    expect(simulation.points[1]).toMatchObject({ x: 500, y: -300 })
    // The others were pulled towards it by their links.
    const rest = layoutGraph(graph)
    expect(simulation.points[0]!.x).not.toBeCloseTo(rest[0]!.x, 0)
  })

  test('a released node moves again, and reheat wakes a settled layout', () => {
    const simulation = simulateGraph(graph)
    while (simulation.tick(50)) {
      // until it rests
    }
    expect(simulation.tick()).toBe(false)

    simulation.pin(0, 900, 900)
    simulation.release(0)
    simulation.reheat()
    expect(simulation.tick()).toBe(true)
    while (simulation.tick(50)) {
      // until it rests again
    }

    expect(Math.hypot(simulation.points[0]!.x, simulation.points[0]!.y)).toBeLessThan(900)
  })
})

describe('graphOf attachments', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ovc-graph-attach-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  async function drawingVault(): Promise<VaultIndex> {
    await writeNote(root, 'Notes/a.md', '![[drawing.excalidraw]] ![[photo.png]]')
    await writeNote(root, 'Notes/b.md', '![[drawing.excalidraw]]')
    await writeNote(root, 'Drawings/drawing.excalidraw', '{}')
    await writeNote(root, 'Drawings/photo.png', 'png')
    return readVault(root)
  }

  test('draws an attachment of a chosen extension that a note embeds', async () => {
    const graph = graphOf(await drawingVault(), { attachments: ['.excalidraw'] })

    expect(graph.nodes.map((node) => node.path)).toEqual([
      'Drawings/drawing.excalidraw',
      'Notes/a.md',
      'Notes/b.md',
    ])
    expect(graph.edges.map((edge) => [edge.from, edge.to])).toEqual([
      ['Notes/a.md', 'Drawings/drawing.excalidraw'],
      ['Notes/b.md', 'Drawings/drawing.excalidraw'],
    ])
    const drawing = graph.nodes.find((node) => node.kind === 'attachment')
    expect(drawing).toMatchObject({
      title: 'drawing.excalidraw',
      folder: 'Drawings',
      degree: 2,
    })
  })

  test('draws no attachment by default', async () => {
    const graph = graphOf(await drawingVault())

    expect(graph.nodes.map((node) => node.path)).toEqual(['Notes/a.md', 'Notes/b.md'])
    expect(graph.edges).toEqual([])
    expect(graph.nodes.every((node) => node.kind === 'note')).toBe(true)
  })

  test('one note embedding one drawing gives 2 nodes and 1 edge, none without the option', async () => {
    await writeNote(root, 'Notes/a.md', '![[drawing.excalidraw]]')
    await writeNote(root, 'Drawings/drawing.excalidraw', '{}')
    const index = await readVault(root)

    const withDrawings = graphOf(index, { attachments: ['.excalidraw'] })
    expect([withDrawings.nodes.length, withDrawings.edges.length]).toEqual([2, 1])
    const without = graphOf(index)
    expect([without.nodes.length, without.edges.length]).toEqual([1, 0])
  })

  test('one note with only a plain link to a drawing gives 1 edge', async () => {
    await writeNote(root, 'Notes/a.md', '[[drawing.excalidraw]]')
    await writeNote(root, 'Drawings/drawing.excalidraw', '{}')

    const graph = graphOf(await readVault(root), { attachments: ['.excalidraw'] })

    expect(graph.edges).toEqual([
      { from: 'Notes/a.md', to: 'Drawings/drawing.excalidraw', embed: false },
    ])
  })

  test('exclude drops an attachment path too', async () => {
    const graph = graphOf(await drawingVault(), {
      attachments: ['.EXCALIDRAW'],
      exclude: ['Drawings/'],
    })

    expect(graph.nodes.map((node) => node.path)).toEqual(['Notes/a.md', 'Notes/b.md'])
    expect(graph.edges).toEqual([])
  })
})
