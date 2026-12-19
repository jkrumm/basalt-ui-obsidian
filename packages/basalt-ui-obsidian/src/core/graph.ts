/**
 * The note graph: `graphOf` reduces a `VaultIndex` to nodes and links, `localGraph` cuts the
 * neighbourhood of one note out of it, and `simulateGraph` / `layoutGraph` place the nodes with a
 * seeded force layout. Plain data in, plain data out — no DOM, no React — so a server can compute a
 * picture and a client can draw it. The component that draws it is `VaultGraph`.
 *
 * Imports nothing but `d3-force` (the layout) and types; in particular not `ignore.ts`, which pulls
 * `node:fs` into a browser bundle.
 */
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force'
import type { Simulation, SimulationNodeDatum } from 'd3-force'
import type { VaultIndex } from './types.js'

/** One note or attachment in the graph. */
export type GraphNode = {
  /** Vault-relative path of the note or attachment. */
  readonly path: string
  readonly title: string
  /** First path segment when the note sits in a folder, else `''` (a note at the vault root). */
  readonly folder: string
  /** How many other notes this one is linked with, either way; a pair counts once. */
  readonly degree: number
  /**
   * The note's tags as its frontmatter spells them. Optional so a host that builds nodes itself keeps
   * compiling; `graphOf` always fills it.
   */
  readonly tags?: readonly string[]
  /**
   * `'attachment'` for a file that is not a note (see {@link GraphOfOptions.attachments}), else
   * `'note'`. Optional so a host that builds nodes itself keeps compiling; absent reads as a note;
   * `graphOf` always fills it.
   */
  readonly kind?: 'note' | 'attachment'
}

/** One link between two notes, `from` the note that holds it. */
export type GraphEdge = {
  readonly from: string
  readonly to: string
  /** True when every link from `from` to `to` is an embed (`![[…]]`). */
  readonly embed: boolean
}

export type VaultGraph = {
  /** Sorted by path, so a graph of the same vault always lists its nodes in the same order. */
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
}

export type GraphOfOptions = {
  /**
   * Notes left out, same shape as `ReadVaultOptions.ignore`: a path prefix ending in `/` drops a
   * folder, an exact vault-relative path drops one note. A link to or from one is dropped with it.
   */
  readonly exclude?: readonly string[]
  /**
   * File extensions, with the dot (`['.excalidraw']`), whose attachments the graph draws: each one
   * a note embeds gets a node (`kind: 'attachment'`, the file name as its title) and an edge from
   * every note that embeds it. Compared case-insensitively. Default: none, and an attachment is not
   * in the graph. `exclude` applies to attachment paths too.
   */
  readonly attachments?: readonly string[]
}

function excluder(entries: readonly string[]): (path: string) => boolean {
  return (path) =>
    entries.some((entry) =>
      entry.endsWith('/') ? path === entry.slice(0, -1) || path.startsWith(entry) : path === entry,
    )
}

/** The folder a note is coloured and grouped by: its first path segment, `''` at the vault root. */
export function topFolder(path: string): string {
  const slash = path.indexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/**
 * Every note as a node and every resolved link between two distinct notes as an edge. A dead link
 * and a link to the note itself draw nothing; several links from one note to another make one edge.
 * With `options.attachments`, an attachment of a chosen extension that a note links is a node too.
 */
export function graphOf(index: VaultIndex, options: GraphOfOptions = {}): VaultGraph {
  const excluded = excluder(options.exclude ?? [])
  const notes = index.notes.filter((note) => !excluded(note.path))
  const present = new Set(notes.map((note) => note.path))
  const extensions = (options.attachments ?? []).map((extension) => extension.toLowerCase())
  const drawsAttachment = (path: string): boolean => {
    if (excluded(path)) return false
    const lower = path.toLowerCase()
    return extensions.some((extension) => lower.endsWith(extension))
  }
  const attachmentPaths = new Set(index.attachments)
  const shownAttachments = new Set<string>()

  const edgeByKey = new Map<string, { from: string; to: string; embed: boolean }>()
  for (const note of notes) {
    for (const link of note.links) {
      const to = link.resolvedPath
      if (to === undefined || to === note.path) continue
      if (!present.has(to)) {
        if (!attachmentPaths.has(to) || !drawsAttachment(to)) continue
        shownAttachments.add(to)
      }
      const key = `${note.path}\0${to}`
      const known = edgeByKey.get(key)
      if (known === undefined) edgeByKey.set(key, { from: note.path, to, embed: link.embed })
      else known.embed = known.embed && link.embed
    }
  }

  const neighbours = new Map<string, Set<string>>()
  const touch = (a: string, b: string) => {
    const set = neighbours.get(a)
    if (set === undefined) neighbours.set(a, new Set([b]))
    else set.add(b)
  }
  for (const { from, to } of edgeByKey.values()) {
    touch(from, to)
    touch(to, from)
  }

  const nodes = notes
    .map((note): GraphNode => ({
      path: note.path,
      title: note.title,
      folder: topFolder(note.path),
      degree: neighbours.get(note.path)?.size ?? 0,
      tags: note.tags,
      kind: 'note',
    }))
    .concat(
      [...shownAttachments].map((path): GraphNode => ({
        path,
        title: path.slice(path.lastIndexOf('/') + 1),
        folder: topFolder(path),
        degree: neighbours.get(path)?.size ?? 0,
        tags: [],
        kind: 'attachment',
      })),
    )
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  const edges = [...edgeByKey.values()].toSorted((a, b) =>
    a.from === b.from ? (a.to < b.to ? -1 : 1) : a.from < b.from ? -1 : 1,
  )

  return { nodes, edges }
}

/** The most links out `localGraph` reaches. */
const MAX_DEPTH = 5

/**
 * The notes within `depth` links of `path` (either direction), `path` included, with the edges
 * between them. `depth` runs from 1 to 5 (a value outside is clamped). `degree` stays the note's
 * degree in the whole graph, so a node keeps its size when the picture narrows. An unknown `path`
 * gives an empty graph.
 */
export function localGraph(graph: VaultGraph, path: string, depth = 1): VaultGraph {
  if (!graph.nodes.some((node) => node.path === path)) return { nodes: [], edges: [] }
  const reach = Math.min(MAX_DEPTH, Math.max(1, Math.floor(depth)))

  const around = new Map<string, Set<string>>()
  const link = (a: string, b: string) => {
    const set = around.get(a)
    if (set === undefined) around.set(a, new Set([b]))
    else set.add(b)
  }
  for (const { from, to } of graph.edges) {
    link(from, to)
    link(to, from)
  }

  const keep = new Set([path])
  let frontier = [path]
  for (let step = 0; step < reach; step++) {
    const next: string[] = []
    for (const current of frontier) {
      for (const other of around.get(current) ?? []) {
        if (keep.has(other)) continue
        keep.add(other)
        next.push(other)
      }
    }
    frontier = next
  }

  return {
    nodes: graph.nodes.filter((node) => keep.has(node.path)),
    edges: graph.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)),
  }
}

export type GraphFilter = {
  /** Keep only notes whose top folder is listed (`''` is the vault root). Omitted: every folder. */
  readonly folders?: readonly string[]
  /**
   * Keep only notes that carry a listed tag or a tag below it: `a` keeps `a` and `a/b`. A leading
   * `#` is ignored, case is not. Omitted: every note, tagged or not.
   */
  readonly tags?: readonly string[]
}

function bareTag(tag: string): string {
  return tag.startsWith('#') ? tag.slice(1) : tag
}

/**
 * The part of `graph` that passes `filter`: the kept notes and the edges between two of them.
 * `degree` stays the note's degree in the whole graph, so a node keeps its size when the picture
 * narrows. Both lists given: a note must pass both.
 */
export function filterGraph(graph: VaultGraph, filter: GraphFilter): VaultGraph {
  if (filter.folders === undefined && filter.tags === undefined) return graph
  const folders = filter.folders === undefined ? undefined : new Set(filter.folders)
  const wanted = filter.tags?.map(bareTag)
  const carries = (node: GraphNode): boolean =>
    wanted === undefined ||
    (node.tags ?? []).some((tag) => {
      const own = bareTag(tag)
      return wanted.some((want) => own === want || own.startsWith(`${want}/`))
    })

  const nodes = graph.nodes.filter(
    (node) => (folders === undefined || folders.has(node.folder)) && carries(node),
  )
  const keep = new Set(nodes.map((node) => node.path))
  return {
    nodes,
    edges: graph.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)),
  }
}

/** The paths of the notes whose title contains `query`, ignoring case. An empty query matches nothing. */
export function findNodes(graph: VaultGraph, query: string): readonly string[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  return graph.nodes
    .filter((node) => node.title.toLowerCase().includes(needle))
    .map((node) => node.path)
}

/** The notes linked with `path`, either way, sorted by title. */
export function neighboursOf(graph: VaultGraph, path: string): readonly GraphNode[] {
  const byPath = new Map(graph.nodes.map((node) => [node.path, node]))
  const found = new Map<string, GraphNode>()
  for (const { from, to } of graph.edges) {
    const other = from === path ? to : to === path ? from : undefined
    const node = other === undefined ? undefined : byPath.get(other)
    if (node !== undefined) found.set(node.path, node)
  }
  return [...found.values()].toSorted(
    (a, b) => a.title.localeCompare(b.title) || (a.path < b.path ? -1 : 1),
  )
}

/**
 * Top folders of a graph, the biggest first (ties by name): the order colours are dealt in. With
 * `order` (the folders of the unfiltered graph, say) those lead in that order and the graph's other
 * folders follow, so narrowing a graph does not re-deal the colours of the folders that stay. A folder of
 * `order` the graph has no note in is kept, so every colour slot stays where it was.
 */
export function graphFolders(graph: VaultGraph, order: readonly string[] = []): readonly string[] {
  const counts = new Map<string, number>()
  for (const node of graph.nodes) counts.set(node.folder, (counts.get(node.folder) ?? 0) + 1)
  const rest = [...counts]
    .toSorted(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .map(([folder]) => folder)
  const given = new Set(order)
  return [...new Set(order), ...rest.filter((folder) => !given.has(folder))]
}

/** Radius, in layout units, of a node of the given degree. */
export function nodeRadius(degree: number): number {
  return 3 + Math.sqrt(degree) * 1.8
}

export type GraphPoint = { x: number; y: number }

/** Each force from 0 to 1; 0.5, the default, is the layout this package always drew. */
export type GraphForces = {
  /** How hard the notes are pulled to the middle. */
  readonly center?: number | undefined
  /** How hard they push each other apart. */
  readonly repel?: number | undefined
  /** How long a link is. */
  readonly link?: number | undefined
}

export type GraphLayoutOptions = {
  /** Seeds the layout's random jiggle; the same graph and seed always give the same positions. Default 1. */
  readonly seed?: number
  readonly forces?: GraphForces
}

export type GraphSimulation = {
  /** One point per `graph.nodes` entry, in that order. Mutated in place by `tick`. */
  readonly points: readonly GraphPoint[]
  /** Advances the layout by up to `count` steps; false once it has settled. */
  tick(count?: number): boolean
  /** Holds note `i` at (`x`, `y`): it moves there at once and the others settle around it. */
  pin(i: number, x: number, y: number): void
  /** Lets note `i` go: the forces move it again. */
  release(i: number): void
  /** Wakes a settled layout, so `tick` moves it again. */
  reheat(): void
}

/** Alpha a `reheat` restarts from: enough to let the others answer a pinned note, not to scramble the picture. */
const REHEAT_ALPHA = 0.3

/** A small seeded generator (mulberry32): all the layout's randomness comes from it. */
function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A force layout of `graph` that you advance yourself: a client that animates ticks it a few steps a
 * frame, and `layoutGraph` ticks it to rest. Both end on the same positions, because every step is
 * deterministic for a seed.
 */
export function simulateGraph(
  graph: VaultGraph,
  options: GraphLayoutOptions = {},
): GraphSimulation {
  const slot = new Map(graph.nodes.map((node, i) => [node.path, i]))
  const random = seeded(options.seed ?? 1)
  // Start on a seeded scatter rather than d3's spiral, so the seed picks the picture, not just the jiggle.
  const spread = 30 * Math.sqrt(graph.nodes.length)
  const bodies: SimulationNodeDatum[] = graph.nodes.map(() => ({
    x: (random() - 0.5) * spread,
    y: (random() - 0.5) * spread,
  }))
  const { center = 0.5, repel = 0.5, link = 0.5 } = options.forces ?? {}
  const links = graph.edges.flatMap((edge) => {
    const source = slot.get(edge.from)
    const target = slot.get(edge.to)
    return source === undefined || target === undefined ? [] : [{ source, target }]
  })

  const simulation: Simulation<SimulationNodeDatum, undefined> = forceSimulation(bodies)
    .randomSource(random)
    .force(
      'link',
      forceLink(links)
        .distance(68 * link)
        .strength(0.5),
    )
    .force(
      'charge',
      forceManyBody<SimulationNodeDatum>()
        .strength((_node, i) => (-40 - 8 * Math.sqrt(graph.nodes[i]?.degree ?? 0)) * 2 * repel)
        .distanceMax(360),
    )
    .force('center', forceCenter(0, 0))
    .force('x', forceX(0).strength(0.08 * center))
    .force('y', forceY(0).strength(0.08 * center))
    .force(
      'collide',
      forceCollide<SimulationNodeDatum>().radius(
        (_node, i) => nodeRadius(graph.nodes[i]?.degree ?? 0) + 2,
      ),
    )
    .stop()

  // The bodies are the points: every tick moves them.
  const points = bodies as unknown as GraphPoint[]

  return {
    points,
    tick(count = 1) {
      for (let step = 0; step < count && simulation.alpha() >= simulation.alphaMin(); step++) {
        simulation.tick()
      }
      return simulation.alpha() >= simulation.alphaMin()
    },
    pin(i, x, y) {
      const body = bodies[i]
      if (body === undefined) return
      body.fx = x
      body.fy = y
      body.x = x
      body.y = y
    },
    release(i) {
      const body = bodies[i]
      if (body === undefined) return
      body.fx = null
      body.fy = null
    },
    reheat() {
      simulation.alpha(REHEAT_ALPHA)
    },
  }
}

/** The settled positions of `graph`, one per node in `graph.nodes` order. */
export function layoutGraph(
  graph: VaultGraph,
  options: GraphLayoutOptions = {},
): readonly GraphPoint[] {
  const simulation = simulateGraph(graph, options)
  while (simulation.tick(50)) {
    // runs to rest: alpha decays on a fixed schedule, so this is a few hundred steps at most
  }
  return simulation.points.map(({ x, y }) => ({ x, y }))
}
