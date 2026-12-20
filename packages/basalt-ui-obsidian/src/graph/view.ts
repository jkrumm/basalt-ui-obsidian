/**
 * The maths of `VaultGraph`'s camera, kept apart from the component so it runs, and is tested,
 * without a canvas. A view maps layout units ("world") to canvas pixels: `screen = world * k + (x, y)`.
 */
import { nodeRadius } from '../core/graph.js'
import type { GraphNode, GraphPoint } from '../core/graph.js'

export type GraphView = {
  readonly x: number
  readonly y: number
  readonly k: number
  /** The vertical scale as a multiple of `k`, over 1 where a fit spreads a graph down a tall box. Default 1. */
  readonly stretch?: number
}

/** The most a fitted view magnifies: a graph of three notes should not fill the screen. */
const MAX_FIT = 5
/** How far the reader may zoom out and in, relative to the fitted view. */
export const MIN_ZOOM = 0.4
export const MAX_ZOOM = 12

export type FitOptions = {
  /** Centre the view on this point instead of the middle of the bounding box (the focus of a local graph). */
  readonly center?: GraphPoint | undefined
  /** Extra room under the lowest point, for the title drawn below a node. */
  readonly labelRoom?: number
  /**
   * How much more than across a fit may spread the points down, to use a box taller than the graph
   * (a phone's), where titles need the room. Default 1: the graph keeps its shape.
   */
  readonly maxStretch?: number
}

/**
 * A view that fits every point in a `width` x `height` canvas with `pad` pixels to spare. It centres
 * the bounding box, or with `options.center` puts that point at the middle of the canvas and scales so
 * the farthest point on each side still fits.
 */
export function fitView(
  points: readonly GraphPoint[],
  width: number,
  height: number,
  pad = 24,
  options: FitOptions = {},
): GraphView {
  if (points.length === 0 || width <= 0 || height <= 0) return { x: width / 2, y: height / 2, k: 1 }
  const { center, labelRoom = 0, maxStretch = 1 } = options
  /** The scale and stretch for the most the box takes across (`across`) and down (`down`). */
  const scaleFor = (across: number, down: number) => {
    const k = Math.max(Math.min(MAX_FIT, across, down), 0.01)
    return { k, stretch: Math.max(1, Math.min(maxStretch, down / k)) }
  }
  if (center !== undefined) {
    let reachX = 1
    let above = 1
    let below = 1
    for (const { x, y } of points) {
      reachX = Math.max(reachX, Math.abs(x - center.x))
      above = Math.max(above, center.y - y)
      below = Math.max(below, y - center.y)
    }
    const { k, stretch } = scaleFor(
      (width / 2 - pad) / reachX,
      Math.min((height / 2 - pad) / above, (height / 2 - pad - labelRoom) / below),
    )
    return { k, stretch, x: width / 2 - center.x * k, y: height / 2 - center.y * k * stretch }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const { x, y } of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  const spanX = Math.max(maxX - minX, 1)
  const spanY = Math.max(maxY - minY, 1)
  const { k, stretch } = scaleFor((width - 2 * pad) / spanX, (height - 2 * pad) / spanY)
  return {
    k,
    stretch,
    x: width / 2 - ((minX + maxX) / 2) * k,
    y: height / 2 - ((minY + maxY) / 2) * k * stretch,
  }
}

/** Zooms by `factor` about the canvas point (`px`, `py`), clamped to [`min`, `max`] in absolute scale. */
export function zoomAt(
  view: GraphView,
  px: number,
  py: number,
  factor: number,
  limits: { readonly min: number; readonly max: number },
): GraphView {
  const k = Math.min(limits.max, Math.max(limits.min, view.k * factor))
  const ratio = k / view.k
  return { ...view, k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
}

/** The screen rectangle a title occupies: `x`, `y` its top left. */
export type LabelBox = {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** True when the two rectangles share any area. */
export function overlaps(a: LabelBox, b: LabelBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/**
 * Claims `box` for a title: true, and recorded in `taken`, when it overlaps none already there;
 * false, nothing recorded, when it does. Call in priority order so the titles that matter stay.
 */
export function claimLabel(taken: LabelBox[], box: LabelBox): boolean {
  if (taken.some((t) => overlaps(box, t))) return false
  taken.push(box)
  return true
}

/**
 * `box` slid sideways to lie inside a canvas `width` wide, `edge` pixels from its sides; a box wider
 * than that is left at the left edge.
 */
export function clampLabel(box: LabelBox, width: number, edge = 0): LabelBox {
  const x = Math.max(edge, Math.min(box.x, width - edge - box.w))
  return x === box.x ? box : { ...box, x }
}

/** A dot as drawn: its centre and radius in canvas pixels. */
export type ScreenDot = GraphPoint & { readonly r: number }

/**
 * Pixels every other dot keeps from a title, over the 4 to 6 between the title and its own, so the
 * title reads as its own dot's.
 */
export const TITLE_CLEARANCE = 10
/** Pixels more for a dot over or under a title: there it is read as that dot's name. */
const LINE_CLEARANCE = 16
/** Pixels a title keeps from the sides of its box. */
const EDGE = 6
/** Pixels kept between two titles above each other, so they do not read as one. */
const TITLE_GAP = 4
/** How often titles are placed again with the ones left over first. */
const TITLE_ROUNDS = 6
/**
 * Pixels a leader line and the title at its end keep from every other dot. Less than a title beside its
 * dot needs: the line says whose it is.
 */
const LEADER_ROOM = 4
/** Pixels more, past `LEADER_ROOM`, for a dot over or under a title on a leader: it reads as its name. */
const LEADER_STACK_CLEARANCE = 10
/**
 * How many titles are searched for a leader spot in one picture: a search scans every dot many times,
 * and a hovered hub of a large vault names a hundred neighbours. Covers the hubs named at rest.
 */
const MAX_LEADER_SEARCHES = 16

/** Pixels between a title's rectangle and the rim of a dot; negative where it covers the dot. */
export function clearance(box: LabelBox, dot: ScreenDot): number {
  const dx = Math.max(box.x - dot.x, 0, dot.x - (box.x + box.w))
  const dy = Math.max(box.y - dot.y, 0, dot.y - (box.y + box.h))
  return Math.hypot(dx, dy) - dot.r
}

/** True where no title holds `spot`, `TITLE_GAP` kept above and below it. */
function isFree(taken: readonly LabelBox[], spot: LabelBox): boolean {
  const spaced = { ...spot, y: spot.y - TITLE_GAP, h: spot.h + 2 * TITLE_GAP }
  return !taken.some((held) => overlaps(spaced, held))
}

/** `claimLabel` with `TITLE_GAP` kept above and below. */
function claimSpaced(taken: LabelBox[], spot: LabelBox): boolean {
  if (!isFree(taken, spot)) return false
  taken.push(spot)
  return true
}

/** A title's rectangle, with the line to its dot where it could not sit beside it. */
export type PlacedTitle = LabelBox & {
  /** Set where the title goes on two lines. */
  readonly wrapped?: boolean | undefined
  readonly leader?: { readonly from: GraphPoint; readonly to: GraphPoint } | undefined
}

export type WantedTitle = {
  /** Index into the dots of the note the title names. */
  readonly dot: number
  readonly w: number
  /** The width of the title broken over two lines, tried where one line finds no spot. */
  readonly wrappedW?: number | undefined
  /** May go anywhere around its dot, not only under it, and further out on a leader line. */
  readonly named: boolean
  /** Must show: with no spot and no leader it takes the spot farthest from the other dots. */
  readonly must: boolean
}

/**
 * A rectangle for each wanted title, or `undefined` where it is dropped. Call with the titles that
 * matter first: each takes the first spot inside the box that no earlier title holds and that reads as
 * its own, every other dot staying `TITLE_CLEARANCE` away. A title that must show and found no such
 * spot goes first in another round (the first wanted one stays first), and the round with the fewest
 * left over wins. A named title still left over moves further out on a leader line that crosses no
 * other dot, the title needing only the line's own room there, and one that must show and finds none takes the spot farthest from the other dots.
 */
export function placeTitles(
  dots: readonly (ScreenDot | undefined)[],
  wanted: readonly WantedTitle[],
  box: { readonly width: number; readonly height: number; readonly line: number },
): (PlacedTitle | undefined)[] {
  const candidates = wanted.map((title) => spotsFor(dots[title.dot], title, box))
  // Judging a spot scans every dot, so only a spot no title holds is judged, and once for all rounds.
  const judged = new Map<LabelBox, boolean>()
  const reads = (own: number, spot: LabelBox) => {
    const known = judged.get(spot) ?? readsAsOwn(dots, own, spot)
    judged.set(spot, known)
    return known
  }
  const attempt = (order: readonly number[]) => {
    const taken: LabelBox[] = []
    const placed: (PlacedTitle | undefined)[] = wanted.map(() => undefined)
    for (const i of order) {
      const own = wanted[i]?.dot ?? -1
      placed[i] = candidates[i]?.find(
        (spot) => isFree(taken, spot) && reads(own, spot) && claimSpaced(taken, spot),
      )
    }
    const missed = order.filter((i) => wanted[i]?.must === true && placed[i] === undefined)
    return { taken, placed, missed }
  }

  let order: number[] = wanted.map((_, i) => i)
  let best = attempt(order)
  for (let round = 1; round < TITLE_ROUNDS && best.missed.length > 0; round++) {
    const missed = attempt(order).missed
    const first = order.slice(0, 1)
    const front = missed.filter((i) => !first.includes(i))
    order = [...first, ...front, ...order.filter((i) => !first.includes(i) && !front.includes(i))]
    const next = attempt(order)
    if (next.missed.length < best.missed.length) best = next
  }

  let searches = 0
  wanted.forEach((title, i) => {
    if (!title.named || best.placed[i] !== undefined) return
    const leader =
      searches++ < MAX_LEADER_SEARCHES ? leaderSpot(dots, title, box, best.taken) : undefined
    best.placed[i] = leader
    if (leader !== undefined || !title.must) return
    best.placed[i] = roomiest(dots, title.dot, candidates[i] ?? [], best.taken)
  })
  return best.placed
}

/** The spot farthest from the other dots that no title holds, claimed in `taken`. */
function roomiest(
  dots: readonly (ScreenDot | undefined)[],
  own: number,
  spots: readonly PlacedTitle[],
  taken: LabelBox[],
): PlacedTitle | undefined {
  let best: PlacedTitle | undefined
  let most = -Infinity
  for (const spot of spots) {
    if (taken.some((held) => overlaps(spot, held))) continue
    const room = roomAround(dots, own, spot, most)
    if (room > most) [best, most] = [spot, room]
  }
  if (best !== undefined) taken.push(best)
  return best
}

/** How far past its dot's rim a title on a leader line may sit, nearest first. */
const LEADER_GAPS = [10, 16, 22, 28, 36, 44, 58, 72, 88]
/** The directions a leader tries, as degrees clockwise from the right: down, up, sides, corners, between. */
const LEADER_ANGLES = [
  90, 270, 0, 180, 45, 135, 315, 225, 68, 112, 248, 292, 22, 158, 202, 338, 79, 101, 259, 281, 11,
  169, 191, 349, 56, 124, 236, 304, 34, 146, 214, 326,
]

/**
 * A spot out on a leader line, claimed in `taken` together with the line: title and line keep
 * `LEADER_ROOM` from the other dots, so the line says whose the title is.
 */
function leaderSpot(
  dots: readonly (ScreenDot | undefined)[],
  title: WantedTitle,
  box: { readonly width: number; readonly height: number; readonly line: number },
  taken: LabelBox[],
): PlacedTitle | undefined {
  const { dot: own } = title
  const at = dots[own]
  if (at === undefined || at.x < 0 || at.x > box.width || at.y < 0 || at.y > box.height) return
  const others = dots.filter((dot, j): dot is ScreenDot => j !== own && dot !== undefined)
  const tries = shapes(title, box.line).flatMap((shape) =>
    LEADER_GAPS.map((gap) => ({ ...shape, gap })),
  )
  // The shortest leader first, on one line before two.
  for (const { w, h, wrapped, gap } of tries.toSorted((a, b) => a.gap - b.gap)) {
    for (const angle of LEADER_ANGLES) {
      const cos = Math.cos((angle * Math.PI) / 180)
      const sin = Math.sin((angle * Math.PI) / 180)
      const to = { x: at.x + cos * (at.r + gap), y: at.y + sin * (at.r + gap) }
      const spot = { x: to.x + ((cos - 1) * w) / 2, y: to.y + ((sin - 1) * h) / 2, w, h }
      if (
        spot.x < EDGE ||
        spot.x + w > box.width - EDGE ||
        spot.y < 0 ||
        spot.y + h - 2 > box.height
      ) {
        continue
      }
      const from = { x: at.x + cos * (at.r + 1), y: at.y + sin * (at.r + 1) }
      // Points along the line, as small boxes: clear of the other dots and of every title.
      const line = Array.from({ length: 5 }, (_, i) => ({
        x: from.x + ((to.x - from.x) * i) / 4 - 1,
        y: from.y + ((to.y - from.y) * i) / 4 - 1,
        w: 2,
        h: 2,
      }))
      if (roomAround(dots, own, spot, LEADER_ROOM, LEADER_STACK_CLEARANCE) < LEADER_ROOM) continue
      if (line.some((part) => others.some((dot) => clearance(part, dot) < LEADER_ROOM))) continue
      if ([spot, ...line].some((part) => taken.some((held) => overlaps(part, held)))) continue
      taken.push(spot, ...line)
      return { ...spot, wrapped, leader: { from, to } }
    }
  }
  return undefined
}

/** The sizes a title may be drawn at: one line, then two where it can be broken. */
function shapes({ w, wrappedW }: WantedTitle, line: number) {
  const one = { w, h: line + 2, wrapped: false }
  return wrappedW === undefined ? [one] : [one, { w: wrappedW, h: 2 * line + 2, wrapped: true }]
}

/** The spots a title may take inside the box, best first. */
function spotsFor(
  at: ScreenDot | undefined,
  title: WantedTitle,
  box: { readonly width: number; readonly height: number; readonly line: number },
): PlacedTitle[] {
  // Off the canvas: nothing to read, and nothing to claim.
  if (at === undefined || at.x < 0 || at.x > box.width || at.y < 0 || at.y > box.height) return []
  return shapes(title, box.line).flatMap(({ w, h, wrapped }) =>
    labelSpots(at, at.r, w, h, title.named)
      // At the side: slid in, so it is not cut.
      .map((spot) => ({ ...clampLabel(spot, box.width, EDGE), wrapped }))
      // Slid in, it may have landed on its own dot.
      .filter((spot) => spot.y >= 0 && spot.y + h - 2 <= box.height && clearance(spot, at) >= 0),
  )
}

/** How near a dot other than `own` comes to a title at `spot`; stops looking once under `enough`. */
function roomAround(
  dots: readonly (ScreenDot | undefined)[],
  own: number,
  spot: LabelBox,
  enough = -Infinity,
  stacked = LINE_CLEARANCE,
): number {
  let room = Infinity
  for (let j = 0; j < dots.length && room >= enough; j++) {
    const other = dots[j]
    if (j === own || other === undefined) continue
    // A dot over or under a title reads as the one it names, from further off.
    const inLine = other.x > spot.x - other.r && other.x < spot.x + spot.w + other.r
    room = Math.min(room, clearance(spot, other) - (inLine ? stacked : 0))
  }
  return room
}

/** True where a title at `spot` reads as the one of dot `own`. */
function readsAsOwn(
  dots: readonly (ScreenDot | undefined)[],
  own: number,
  spot: LabelBox,
): boolean {
  const at = dots[own]
  if (at === undefined) return false
  // Its own dot stays the nearest: a spot further out needs that much more room.
  const needed = Math.max(TITLE_CLEARANCE, clearance(spot, at) + 6)
  return roomAround(dots, own, spot, needed) >= needed
}

/**
 * Where the title of a node at `at` with radius `r` may go, best first: under it, and for a title
 * that is named (`all`) over it, beside it or off a corner too.
 */
export function labelSpots(
  at: GraphPoint,
  r: number,
  w: number,
  h: number,
  all: boolean,
): LabelBox[] {
  const under = { x: at.x - w / 2, y: at.y + r + 4, w, h }
  if (!all) return [under]
  const over = at.y - r - 4 - h
  const right = at.x + r + 4
  const left = at.x - r - 4 - w
  // Off a corner: clear of the dot's own edge at 45 degrees.
  const d = r * 0.75 + 2
  return [
    under,
    { ...under, y: over },
    { x: right, y: at.y - h / 2, w, h },
    { x: left, y: at.y - h / 2, w, h },
    { x: at.x + d, y: at.y + d, w, h },
    { x: at.x - d - w, y: at.y + d, w, h },
    { x: at.x + d, y: at.y - d - h, w, h },
    { x: at.x - d - w, y: at.y - d - h, w, h },
    // Under or over with the dot near one end, then one line further out.
    { ...under, x: at.x - w / 4 },
    { ...under, x: at.x - (w * 3) / 4 },
    { ...under, x: at.x - w / 4, y: over },
    { ...under, x: at.x - (w * 3) / 4, y: over },
    { ...under, y: under.y + h },
    { ...under, y: over - h },
  ]
}

export function toScreen(view: GraphView, point: GraphPoint): GraphPoint {
  return { x: point.x * view.k + view.x, y: point.y * view.k * (view.stretch ?? 1) + view.y }
}

/** The layout point under a canvas point: `toScreen` backwards. */
export function toWorld(view: GraphView, point: GraphPoint): GraphPoint {
  return { x: (point.x - view.x) / view.k, y: (point.y - view.y) / (view.k * (view.stretch ?? 1)) }
}

/** The side of the square a note needs for a dot at its full size. */
const FULL_ROOM = 160
/** The least share of its size a dot keeps. */
const MIN_ROOM = 0.35

/**
 * The share of their size dots keep with `count` of them in a `width` x `height` box: where notes
 * crowd, a phone's box above all, they shrink by the room each has, to leave it to the titles
 * (`screenRadius` still keeps a dot at `MIN_MARK`).
 */
export function roomScale(width: number, height: number, count: number): number {
  const room = (width * height) / Math.max(count, 1)
  return Math.min(1, Math.max(MIN_ROOM, room / FULL_ROOM ** 2))
}

/** Pixels of radius under which a square, a diamond and a circle look alike. */
const MIN_MARK = 4.5

/**
 * A node's radius on screen, never under `MIN_MARK` so its folder's shape still reads zoomed out. Past 1x
 * it grows with the root of the zoom, so magnifying opens room between the dots for their titles.
 * `scale` (default 1) grows or shrinks every node alike.
 */
export function screenRadius(view: GraphView, node: GraphNode, scale = 1): number {
  const zoom = view.k > 1 ? Math.sqrt(view.k) : view.k
  return Math.max(MIN_MARK, nodeRadius(node.degree) * zoom * scale)
}

/** The least a note can be pointed at, as a radius: a shrunk dot is still a finger's target. */
const MIN_TARGET = 12

/**
 * The node under the canvas point (`px`, `py`), or `-1`. The pointer gets 3 px of slack beyond a
 * node's edge, and at least `MIN_TARGET` around its centre; where nodes overlap the nearest centre
 * wins. `scale` is the one `screenRadius` draws with.
 */
export function hitTest(
  nodes: readonly GraphNode[],
  points: readonly GraphPoint[],
  view: GraphView,
  px: number,
  py: number,
  scale = 1,
): number {
  let best = -1
  let bestDistance = Infinity
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const point = points[i]
    if (node === undefined || point === undefined) continue
    const at = toScreen(view, point)
    const distance = Math.hypot(at.x - px, at.y - py)
    if (
      distance <= Math.max(MIN_TARGET, screenRadius(view, node, scale) + 3) &&
      distance < bestDistance
    ) {
      best = i
      bestDistance = distance
    }
  }
  return best
}
