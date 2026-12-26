/**
 * VaultGraph — the note graph as a canvas: every note a dot sized by how many notes it is linked
 * with, coloured and shaped by its top folder, every link a line. `graphOf` (core) makes the data; this
 * component lays it out (`simulateGraph`, a seeded force layout, so the same graph is the same
 * picture) and draws it.
 *
 * Canvas, not SVG: the vault this is built for has about 500 notes and 2,000 links, and a node per
 * DOM element would cost more than the layout does. The price is that a canvas has no accessible
 * tree, so the keyboard route is a real list of the active note's neighbours, shown as a scrolling
 * panel over the picture's lower corner while a control in it has focus.
 *
 * Colour comes from basalt-ui's chart and ink tokens only. A canvas cannot read `var()`, so each
 * token is resolved through a probe element in the page — which also keeps it right when the scheme
 * flips, since a scheme change repaints.
 *
 * Motion: unless the reader prefers reduced motion the layout settles in front of them, a few steps
 * a frame; with reduced motion it is settled before the first paint and nothing moves. Both end on
 * the same positions.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Pressable } from 'basalt-ui/ui/button'
import { ScrollArea } from 'basalt-ui/ui/scroll-area'
import { graphFolders, localGraph, neighboursOf, nodeRadius, simulateGraph } from '../core/graph.js'
import type { GraphForces, GraphNode, VaultGraph as VaultGraphData } from '../core/graph.js'
import { drawFolderMark, FolderMark, folderShape, markReach } from './folder-mark.js'
import { FOLDER_TONES, folderTone } from './folder-tone.js'
import classes from './vault-graph.module.css'
import {
  fitView,
  hitTest,
  MAX_ZOOM,
  MIN_ZOOM,
  placeTitles,
  roomScale,
  screenRadius,
  toScreen,
  toWorld,
  zoomAt,
} from './view.js'
import type { GraphView } from './view.js'

export type VaultGraphProps = {
  /** From `graphOf`. */
  readonly graph: VaultGraphData
  /** Vault-relative path of a note: draw only its neighbourhood (see `depth`), the note emphasised. */
  readonly focus?: string
  /** How many links out from `focus` the local graph reaches, 1 to 5. Default 1. */
  readonly depth?: 1 | 2 | 3 | 4 | 5
  /**
   * The order folder colours are dealt in, the first folder getting the first colour (the vault root
   * always takes the faint ink). Pass the order of the whole vault (`graphFolders` of the unfiltered
   * graph) when `graph` is narrowed, so a folder keeps its colour when another is switched off. A
   * folder not listed is dealt after the listed ones, biggest first. Default: `graphFolders(graph)`.
   */
  readonly folders?: readonly string[]
  /** Called with a note's path when its dot, or its entry in the neighbour list, is activated. */
  readonly onOpen?: (path: string) => void
  /**
   * Paths of notes to point out, a title search say: the others dim like a note that is not a
   * neighbour of the hovered one. Hovering a note takes over until the pointer leaves. Omitted: no
   * note is singled out.
   */
  readonly highlight?: ReadonlySet<string> | undefined
  /** Zoom (1 = the fitted view) from which every node carries its title. Default 2.5. */
  readonly labelZoom?: number
  /**
   * Where the titles start to show, as a share of `labelZoom`: they fade from invisible at
   * `labelZoom * labelFade` to solid at `labelZoom`. 1 switches them on all at once. Default 0.6.
   */
  readonly labelFade?: number
  /** The layout's forces, each 0 to 1; see `GraphForces`. A change lays the graph out afresh. */
  readonly forces?: GraphForces | undefined
  /** Multiplies every node's radius. Default 1. */
  readonly nodeScale?: number
  /** Width of a link in pixels. Default 1. */
  readonly linkWidth?: number
  /**
   * A press on a note and a drag moves it, the others settling around it, and it is let go on
   * release; a press that stays within 4 px opens it. False: a drag always pans. Default true.
   */
  readonly draggable?: boolean
  /** Seed of the layout; the same graph and seed always draw the same picture. Default 1. */
  readonly seed?: number
  /** Names the picture for a screen reader. Default `'Note graph'`. */
  readonly label?: string
  readonly className?: string
}

/** Token names, resolved to the browser's colour strings at paint time. */
const CHART_TOKENS = Array.from({ length: FOLDER_TONES }, (_, i) => `--basalt-chart-${i + 1}`)

type Palette = {
  readonly folder: readonly string[]
  readonly ink: string
  readonly inkMuted: string
  readonly inkFaint: string
  readonly edge: string
  readonly brand: string
  readonly canvas: string
  readonly font: string
}

/** Reads each token's computed colour through a probe, so `color-mix()` and scheme switches resolve. */
function readPalette(host: HTMLElement): Palette {
  const probe = document.createElement('span')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  host.appendChild(probe)
  const colour = (token: string): string => {
    probe.style.color = `var(${token})`
    return getComputedStyle(probe).color
  }
  probe.style.fontSize = 'var(--basalt-text-xs)'
  const fontSize = getComputedStyle(probe).fontSize
  const palette: Palette = {
    folder: CHART_TOKENS.map(colour),
    ink: colour('--basalt-ink'),
    inkMuted: colour('--basalt-ink-muted'),
    inkFaint: colour('--basalt-ink-faint'),
    edge: colour('--basalt-line'),
    brand: colour('--basalt-brand'),
    canvas: colour('--basalt-canvas'),
    font: `${fontSize} ${getComputedStyle(host).fontFamily}`,
  }
  host.removeChild(probe)
  return palette
}

/** True while the reader asks for reduced motion; follows a change of the setting. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduced
}

/** Bumps when the scheme flips (`data-theme` on the root, or the system setting under `auto`). */
function useSchemeVersion(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    const observer = new MutationObserver(bump)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', bump)
    return () => {
      observer.disconnect()
      query.removeEventListener('change', bump)
    }
  }, [])
  return version
}

type Size = { readonly width: number; readonly height: number }

const TITLE_MAX = 30
/** A hovered hub with more neighbours than this names only itself until the reader zooms in. */
const MAX_NAMED_NEIGHBOURS = 12
/** Pixels under a node a title takes: the gap, then a line of the caption size. */
const LABEL_ROOM = 24
/** How much further down than across a fitted graph may spread in a tall box. */
const MAX_STRETCH = 2
/** Space kept between two titles. */
const LABEL_GAP = 4
/** How many of the busiest notes are named while nothing is pointed at. */
const NAMED_HUBS = 6
/** The most notes named at rest: those linked about as much as the sixth join it, up to here. */
const MAX_HUBS = 12

function clip(title: string): string {
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title
}

/**
 * The indices of the notes named while nothing is pointed at: the `NAMED_HUBS` with the most links and
 * those at most one link short of the last of them, so no note drawn as large goes without a name.
 */
function busiest(nodes: readonly GraphNode[]): number[] {
  const ranked = nodes
    .map((node, i) => ({ i, degree: node.degree }))
    .toSorted((a, b) => b.degree - a.degree)
  const least = (ranked[NAMED_HUBS - 1]?.degree ?? 0) - 1
  return ranked
    .filter(({ degree }, rank) => rank < NAMED_HUBS || degree >= least)
    .slice(0, MAX_HUBS)
    .map(({ i }) => i)
}

/** `title` broken at the space nearest its middle, or `undefined` when it has none. */
function twoLines(title: string): [string, string] | undefined {
  const spaces = [...title.matchAll(/ /g)].map(({ index }) => index)
  const middle = title.length / 2
  const at = spaces.toSorted((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0]
  return at === undefined ? undefined : [title.slice(0, at), title.slice(at + 1)]
}

/** Same notes (path, title, folder, degree) and same links, whatever the objects holding them. */
function sameGraph(a: VaultGraphData, b: VaultGraphData): boolean {
  if (a === b) return true
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false
  return (
    a.nodes.every((node, i) => {
      const other = b.nodes[i]
      return (
        other !== undefined &&
        node.path === other.path &&
        node.title === other.title &&
        node.folder === other.folder &&
        node.degree === other.degree
      )
    }) &&
    a.edges.every((edge, i) => {
      const other = b.edges[i]
      return other !== undefined && edge.from === other.from && edge.to === other.to
    })
  )
}

/**
 * `graph` itself, or the last graph with the same notes and links: a host that rebuilds the graph
 * object on every change of a setting (a search, a slider) must not lay the picture out afresh, which
 * would drop a dragged note and the reader's pan.
 */
function useSameGraph(graph: VaultGraphData): VaultGraphData {
  const [kept, setKept] = useState(graph)
  // Adjusting state while rendering: React re-renders at once with the new graph.
  if (!sameGraph(kept, graph)) setKept(graph)
  return kept
}

export function VaultGraph({
  graph: given,
  focus,
  depth = 1,
  folders: folderOrder,
  onOpen,
  highlight,
  labelZoom = 2.5,
  labelFade = 0.6,
  forces,
  nodeScale = 1,
  linkWidth = 1,
  draggable = true,
  seed = 1,
  label = 'Note graph',
  className,
}: VaultGraphProps) {
  const graph = useSameGraph(given)
  const shown = useMemo(
    () => (focus === undefined ? graph : localGraph(graph, focus, depth)),
    [graph, focus, depth],
  )
  // Colours are dealt over the whole graph (or the order the app passes), so a note keeps its colour
  // when the picture narrows.
  const folders = useMemo(() => graphFolders(graph, folderOrder), [graph, folderOrder])
  const reduced = useReducedMotion()
  const scheme = useSchemeVersion()

  const { center: centerForce, repel: repelForce, link: linkForce } = forces ?? {}
  const simulation = useMemo(() => {
    const sim = simulateGraph(shown, {
      seed,
      forces: { center: centerForce, repel: repelForce, link: linkForce },
    })
    // A local graph lays its neighbourhood around the focus, so the fitted view fills the box.
    const own = shown.nodes.findIndex((node) => node.path === focus)
    if (own !== -1) sim.pin(own, 0, 0)
    // Reduced motion: settled before anything is painted.
    if (reduced) while (sim.tick(50)) continue
    return sim
  }, [shown, focus, seed, reduced, centerForce, repelForce, linkForce])

  const adjacency = useMemo(() => {
    const slot = new Map(shown.nodes.map((node, i) => [node.path, i]))
    const around: Set<number>[] = shown.nodes.map(() => new Set())
    for (const { from, to } of shown.edges) {
      const a = slot.get(from)
      const b = slot.get(to)
      if (a === undefined || b === undefined) continue
      around[a]?.add(b)
      around[b]?.add(a)
    }
    return { slot, around }
  }, [shown])

  /** Indices (into `shown.nodes`) of the highlighted notes; undefined when nothing is singled out. */
  const marked = useMemo(() => {
    if (highlight === undefined) return undefined
    const set = new Set<number>()
    shown.nodes.forEach((node, i) => {
      if (highlight.has(node.path)) set.add(i)
    })
    return set
  }, [highlight, shown])

  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<GraphView>({ x: 0, y: 0, k: 1 })
  /** The fitted scale, so zoom 1 means "fitted" whatever the graph's size. */
  const fitRef = useRef(1)
  const movedRef = useRef(false)
  const paletteRef = useRef<Palette | undefined>(undefined)
  const paletteSchemeRef = useRef(-1)
  const laidOutRef = useRef<unknown>(undefined)
  const frameRef = useRef(0)

  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [hovered, setHovered] = useState(-1)
  const [panning, setPanning] = useState(false)
  const [listFocus, setListFocus] = useState<string | undefined>(undefined)
  /** The note whose neighbours the list shows, held while focus is inside the list. */
  const [pinned, setPinned] = useState<string | undefined>(undefined)

  const focusIndex = focus === undefined ? -1 : (adjacency.slot.get(focus) ?? -1)
  const hubIndex = useMemo(() => {
    let best = -1
    shown.nodes.forEach((node, i) => {
      if (best === -1 || node.degree > (shown.nodes[best]?.degree ?? 0)) best = i
    })
    return best
  }, [shown])
  const listIndex = listFocus === undefined ? -1 : (adjacency.slot.get(listFocus) ?? -1)
  // The list follows the pointer, not its own focus: moving through the list must not swap the list
  // under the focused entry, and a pointer passing over the canvas must not either (`pinned`).
  const pinnedIndex = pinned === undefined ? -1 : (adjacency.slot.get(pinned) ?? -1)
  /**
   * The note whose links are lit: the hovered one, else the one a focused list is for, so the picture
   * shows what the list counts while `listIndex` marks the entry focus is on.
   */
  const active = hovered !== -1 ? hovered : pinnedIndex
  const subject =
    pinnedIndex !== -1
      ? pinnedIndex
      : hovered !== -1
        ? hovered
        : focusIndex !== -1
          ? focusIndex
          : hubIndex

  /** The size dots are drawn and hit at: `nodeScale`, less where the box is crowded. */
  const dotScale = nodeScale * roomScale(size.width, size.height, shown.nodes.length)

  const paint = useCallback(() => {
    const canvas = canvasRef.current
    const root = rootRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas === null || root === null || !ctx || size.width === 0) return
    if (paletteRef.current === undefined || paletteSchemeRef.current !== scheme) {
      paletteRef.current = readPalette(root)
      paletteSchemeRef.current = scheme
    }
    const palette = paletteRef.current

    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)

    const view = viewRef.current
    const points = simulation.points
    const nodes = shown.nodes
    const lit = active === -1 ? undefined : adjacency.around[active]
    // Hovering a note lights it and its neighbours; with no hover, the highlighted notes are lit.
    const isLit = (i: number) =>
      active === -1 ? marked === undefined || marked.has(i) : i === active || lit?.has(i) === true

    const toneOf = nodes.map((node) => folderTone(folders, node.folder))
    const shapeOf = toneOf.map(folderShape)
    /** How far note `i`'s mark reaches from its centre, in pixels. */
    const reachOf = (node: GraphNode, i: number) =>
      screenRadius(view, node, dotScale) * markReach(shapeOf[i] ?? 'circle')

    // Links: the dimmed ones first, so a lit link lies on top.
    ctx.lineWidth = linkWidth
    for (const pass of [false, true]) {
      ctx.strokeStyle = pass ? palette.brand : palette.edge
      ctx.globalAlpha = pass ? 0.9 : active === -1 && marked === undefined ? 0.35 : 0.1
      ctx.beginPath()
      for (const edge of shown.edges) {
        const a = adjacency.slot.get(edge.from)
        const b = adjacency.slot.get(edge.to)
        const pa = a === undefined ? undefined : points[a]
        const pb = b === undefined ? undefined : points[b]
        if (a === undefined || b === undefined || pa === undefined || pb === undefined) continue
        const touchesActive = active !== -1 && (a === active || b === active)
        if (touchesActive !== pass) continue
        const sa = toScreen(view, pa)
        const sb = toScreen(view, pb)
        ctx.moveTo(sa.x, sa.y)
        ctx.lineTo(sb.x, sb.y)
      }
      ctx.stroke()
    }

    // Notes.
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]
      const point = points[i]
      if (node === undefined || point === undefined) continue
      const at = toScreen(view, point)
      ctx.globalAlpha = isLit(i) ? 1 : 0.18
      const tone = toneOf[i]
      drawFolderMark(ctx, {
        shape: shapeOf[i] ?? 'circle',
        x: at.x,
        y: at.y,
        r: screenRadius(view, node, dotScale),
        colour: (tone === undefined ? undefined : palette.folder[tone - 1]) ?? palette.inkFaint,
        hole: palette.canvas,
      })
      if (i === focusIndex || i === active || i === listIndex) {
        ctx.globalAlpha = 1
        // Ink, not the accent: the accent's blue is also a folder's.
        ctx.strokeStyle = palette.ink
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(at.x, at.y, reachOf(node, i) + 3, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    // Titles: every one fades in towards `labelZoom`; always the active note, its neighbours, the
    // focus and the highlighted notes, and with none of those the busiest notes.
    const zoom = view.k / fitRef.current
    const fadeFrom = labelZoom * labelFade
    const fade =
      zoom >= labelZoom ? 1 : zoom <= fadeFrom ? 0 : (zoom - fadeFrom) / (labelZoom - fadeFrom)
    ctx.font = palette.font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    const focusAround = focusIndex === -1 ? undefined : adjacency.around[focusIndex]
    // A focused list lights one note's links: the busiest notes among them keep their names.
    const hubs = new Set(
      hovered === -1 && focusIndex === -1 && marked === undefined
        ? busiest(nodes).filter(isLit)
        : [],
    )
    const titles: { i: number; named: boolean; rank: number }[] = []
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]
      const point = points[i]
      if (node === undefined || point === undefined) continue
      const named =
        i === active ||
        i === focusIndex ||
        i === listIndex ||
        hubs.has(i) ||
        (active !== -1 &&
          lit?.has(i) === true &&
          (lit.size <= MAX_NAMED_NEIGHBOURS || zoom >= labelZoom)) ||
        (active === -1 && (focusAround?.has(i) === true || marked?.has(i) === true))
      if (!named && !(fade > 0 && isLit(i))) continue
      const rank = i === active ? 0 : i === focusIndex ? 1 : named ? 2 : 3
      titles.push({ i, named, rank })
    }
    // The titles that matter first, then the busier notes; `placeTitles` finds each one a spot that
    // reads as its own dot's. A neighbour of the focus or of the pointed note must show.
    titles.sort((a, b) => a.rank - b.rank || (nodes[b.i]?.degree ?? 0) - (nodes[a.i]?.degree ?? 0))
    const circles = points.map((point, i) => {
      const node = nodes[i]
      if (node === undefined) return undefined
      return { ...toScreen(view, point), r: reachOf(node, i) }
    })
    const textHeight = Number.parseFloat(palette.font) * 1.3 || 16
    const texts = titles.map(({ i }) => clip(nodes[i]?.title ?? ''))
    const widthOf = (text: string) => ctx.measureText(text).width + LABEL_GAP
    const broken = texts.map(twoLines)
    const placed = placeTitles(
      circles,
      titles.map(({ i, named }, at) => ({
        dot: i,
        w: widthOf(texts[at] ?? ''),
        wrappedW: named ? broken[at] && Math.max(...broken[at].map(widthOf)) : undefined,
        named,
        must: named && !hubs.has(i),
      })),
      { width: size.width, height: size.height, line: textHeight },
    )
    placed.forEach((box, at) => {
      const title = titles[at]
      const text = texts[at]
      if (box === undefined || title === undefined || text === undefined) return
      ctx.globalAlpha = title.named ? 1 : fade
      if (box.leader !== undefined) {
        const { from, to } = box.leader
        ctx.beginPath()
        ctx.moveTo(from.x, from.y)
        ctx.lineTo(to.x, to.y)
        // A halo, then ink: told apart from the links it crosses.
        ctx.strokeStyle = palette.canvas
        ctx.lineWidth = 4
        ctx.stroke()
        ctx.strokeStyle = palette.ink
        ctx.lineWidth = 1
        ctx.stroke()
      }
      const x = box.x + box.w / 2
      ctx.strokeStyle = palette.canvas
      ctx.lineWidth = 3
      ctx.fillStyle = title.named ? palette.ink : palette.inkMuted
      const rows = box.wrapped === true ? (broken[at] ?? [text]) : [text]
      rows.forEach((row, n) => {
        ctx.strokeText(row, x, box.y + n * textHeight)
        ctx.fillText(row, x, box.y + n * textHeight)
      })
    })
    ctx.globalAlpha = 1
  }, [
    size,
    simulation,
    shown,
    adjacency,
    folders,
    active,
    hovered,
    focusIndex,
    listIndex,
    marked,
    labelZoom,
    labelFade,
    dotScale,
    linkWidth,
    scheme,
  ])

  const paintRef = useRef(paint)
  useLayoutEffect(() => {
    paintRef.current = paint
  }, [paint])

  const schedulePaint = useCallback(() => {
    if (frameRef.current !== 0) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      paintRef.current()
    })
  }, [])

  /** Fits the view to the layout as it stands, unless the reader has already moved it. */
  const refit = useCallback(() => {
    if (movedRef.current || size.width === 0) return
    const center = focusIndex === -1 ? undefined : simulation.points[focusIndex]
    const view = fitView(simulation.points, size.width, size.height, 24, {
      center,
      labelRoom: LABEL_ROOM,
      maxStretch: MAX_STRETCH,
    })
    viewRef.current = view
    fitRef.current = view.k
  }, [simulation, size, focusIndex])

  // Measure before the first paint, then follow the box.
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const measure = () => {
      const { width, height } = canvas.getBoundingClientRect()
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  // The backing store follows the box and the pixel ratio.
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || size.width === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
  }, [size])

  useLayoutEffect(() => {
    // A new layout starts from a fitted, untouched view.
    if (laidOutRef.current !== simulation) {
      laidOutRef.current = simulation
      movedRef.current = false
    }
    refit()
    paint()
  }, [simulation, refit, paint])

  // Settle the layout in view, a few steps a frame. `animateRef` restarts it once it has rested (a drag).
  const animateRef = useRef<() => void>(() => {})
  useEffect(() => {
    if (reduced) return
    let frame = 0
    const step = () => {
      const moving = simulation.tick(4)
      refit()
      paintRef.current()
      frame = moving ? requestAnimationFrame(step) : 0
    }
    const start = () => {
      if (frame === 0) frame = requestAnimationFrame(step)
    }
    animateRef.current = start
    start()
    return () => {
      animateRef.current = () => {}
      cancelAnimationFrame(frame)
    }
  }, [simulation, reduced, refit])

  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  // A canvas is not repainted when its font arrives: titles measured in the fallback face would stay
  // until the next paint and then move.
  useEffect(() => {
    const { fonts } = document
    fonts?.addEventListener('loadingdone', schedulePaint)
    void fonts?.ready?.then(schedulePaint)
    return () => fonts?.removeEventListener('loadingdone', schedulePaint)
  }, [schedulePaint])

  // The wheel zooms. React attaches wheel listeners as passive, which cannot stop the page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const fit = fitRef.current
      viewRef.current = zoomAt(
        viewRef.current,
        event.clientX - rect.left,
        event.clientY - rect.top,
        Math.exp(-event.deltaY * 0.0015),
        { min: fit * MIN_ZOOM, max: fit * MAX_ZOOM },
      )
      movedRef.current = true
      schedulePaint()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [schedulePaint])

  /** A press in progress: where it is, how far it has travelled, and the note it holds (`-1`: none, it pans). */
  const drag = useRef<
    | {
        pointerId: number
        x: number
        y: number
        travelled: number
        node: number
        offsetX: number
        offsetY: number
      }
    | undefined
  >(undefined)

  const local = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    // One press at a time, with the primary button: a middle click or a second finger is not one.
    if (event.button !== 0 || drag.current !== undefined) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = local(event)
    const view = viewRef.current
    const node = draggable
      ? hitTest(shown.nodes, simulation.points, view, at.x, at.y, dotScale)
      : -1
    const point = node === -1 ? undefined : simulation.points[node]
    const under = toWorld(view, at)
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      travelled: 0,
      node,
      // Where in the note the pointer took hold, so it does not jump to the pointer's centre.
      offsetX: point === undefined ? 0 : point.x - under.x,
      offsetY: point === undefined ? 0 : point.y - under.y,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const held = drag.current
    if (held !== undefined) {
      if (event.pointerId !== held.pointerId) return
      const dx = event.clientX - held.x
      const dy = event.clientY - held.y
      held.x = event.clientX
      held.y = event.clientY
      held.travelled += Math.abs(dx) + Math.abs(dy)
      if (held.travelled > 4) {
        const view = viewRef.current
        movedRef.current = true
        setPanning(true)
        if (held.node === -1) {
          viewRef.current = { ...view, x: view.x + dx, y: view.y + dy }
        } else {
          const at = toWorld(view, local(event))
          simulation.pin(held.node, at.x + held.offsetX, at.y + held.offsetY)
          // Reduced motion: the node moves, nothing else does.
          if (!reduced) {
            simulation.reheat()
            animateRef.current()
          }
        }
        schedulePaint()
      }
      return
    }
    const at = local(event)
    const hit = hitTest(shown.nodes, simulation.points, viewRef.current, at.x, at.y, dotScale)
    setHovered((previous) => (previous === hit ? previous : hit))
  }

  /** Ends the press this pointer holds, letting its note go. */
  const release = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const held = drag.current
    if (held === undefined || event.pointerId !== held.pointerId) return undefined
    drag.current = undefined
    setPanning(false)
    if (held.node !== -1) {
      simulation.release(held.node)
      if (held.travelled > 4 && !reduced) {
        simulation.reheat()
        animateRef.current()
      }
    }
    return held
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const held = release(event)
    if (held === undefined || held.travelled > 4) return
    const at = local(event)
    const hit =
      held.node !== -1
        ? held.node
        : hitTest(shown.nodes, simulation.points, viewRef.current, at.x, at.y, dotScale)
    const node = hit === -1 ? undefined : shown.nodes[hit]
    if (node !== undefined) onOpen?.(node.path)
  }

  const onPointerLeave = () => setHovered(-1)

  /** The folders in the picture, in the order their colours are dealt, the vault root last. */
  const key = useMemo(() => {
    const present = new Set(shown.nodes.map((node) => node.folder))
    return [...folders.filter((folder) => folder !== ''), ''].filter((folder) =>
      present.has(folder),
    )
  }, [shown, folders])

  const subjectNode = subject === -1 ? undefined : shown.nodes[subject]
  const neighbours = subjectNode === undefined ? [] : neighboursOf(shown, subjectNode.path)

  return (
    <div ref={rootRef} className={[classes.root, className].filter(Boolean).join(' ')}>
      <div className={classes.stage}>
        <canvas
          ref={canvasRef}
          className={classes.canvas}
          role="img"
          aria-label={`${label}: ${shown.nodes.length} notes, ${shown.edges.length} links${
            marked === undefined ? '' : `, ${marked.size} highlighted`
          }`}
          data-hover={hovered !== -1}
          data-panning={panning}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onPointerLeave={onPointerLeave}
        />
        {subjectNode === undefined ? null : (
          <nav
            className={classes.neighbours}
            aria-label={`Notes linked with ${subjectNode.title}`}
            onFocus={() => setPinned((held) => held ?? subjectNode.path)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setPinned(undefined)
            }}
          >
            <p className={classes.neighboursHeading}>
              {subjectNode.title}: {neighbours.length} linked{' '}
              {neighbours.length === 1 ? 'note' : 'notes'}
            </p>
            <ScrollArea className={classes.neighboursScroll} fit="wrap">
              <ul className={classes.neighboursList}>
                {neighbours.map((node) => (
                  <li key={node.path}>
                    {onOpen === undefined ? (
                      <span className={classes.neighbour}>
                        <span className={classes.neighbourTitle}>{node.title}</span>
                      </span>
                    ) : (
                      <Pressable
                        size="none"
                        className={classes.neighbour}
                        onClick={() => onOpen(node.path)}
                        onFocus={() => setListFocus(node.path)}
                        onBlur={() => setListFocus(undefined)}
                      >
                        <span className={classes.neighbourTitle}>{node.title}</span>
                      </Pressable>
                    )}
                  </li>
                ))}
              </ul>
            </ScrollArea>
          </nav>
        )}
      </div>
      {key.length > 1 && (
        <ul className={classes.key} aria-label="Folder marks">
          {key.map((folder) => (
            <li key={folder}>
              <FolderMark tone={folderTone(folders, folder)} />
              {folder === '' ? 'Vault root' : folder}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export { nodeRadius }
