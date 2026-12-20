/**
 * The maths of `VaultGraph`'s camera, kept apart from the component so it runs, and is tested,
 * without a canvas. A view maps layout units ("world") to canvas pixels: `screen = world * k + (x, y)`.
 */
import { nodeRadius } from '../core/graph.js'
import type { GraphNode, GraphPoint } from '../core/graph.js'

export type GraphView = { readonly x: number; readonly y: number; readonly k: number }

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
  const { center, labelRoom = 0 } = options
  if (center !== undefined) {
    let reachX = 1
    let above = 1
    let below = 1
    for (const { x, y } of points) {
      reachX = Math.max(reachX, Math.abs(x - center.x))
      above = Math.max(above, center.y - y)
      below = Math.max(below, y - center.y)
    }
    const k = Math.min(
      MAX_FIT,
      (width / 2 - pad) / reachX,
      (height / 2 - pad) / above,
      (height / 2 - pad - labelRoom) / below,
    )
    const scale = Math.max(k, 0.01)
    return { k: scale, x: width / 2 - center.x * scale, y: height / 2 - center.y * scale }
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
  const k = Math.min(MAX_FIT, (width - 2 * pad) / spanX, (height - 2 * pad) / spanY)
  const scale = Math.max(k, 0.01)
  return {
    k: scale,
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: height / 2 - ((minY + maxY) / 2) * scale,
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
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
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

/** `box` slid sideways to lie inside a canvas `width` wide; a box wider than the canvas is left at the left edge. */
export function clampLabel(box: LabelBox, width: number): LabelBox {
  const x = Math.max(0, Math.min(box.x, width - box.w))
  return x === box.x ? box : { ...box, x }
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
    // One line further out, for a title that found no room beside the dot.
    { ...under, y: under.y + h },
    { ...under, y: over - h },
  ]
}

export function toScreen(view: GraphView, point: GraphPoint): GraphPoint {
  return { x: point.x * view.k + view.x, y: point.y * view.k + view.y }
}

/**
 * A node's radius on screen, never under 2 px so a hub's neighbours stay visible zoomed out. Past 1x
 * it grows with the root of the zoom, so magnifying opens room between the dots for their titles.
 * `scale` (default 1) grows or shrinks every node alike.
 */
export function screenRadius(view: GraphView, node: GraphNode, scale = 1): number {
  const zoom = view.k > 1 ? Math.sqrt(view.k) : view.k
  return Math.max(2, nodeRadius(node.degree) * zoom * scale)
}

/**
 * The node under the canvas point (`px`, `py`), or `-1`. The pointer gets 3 px of slack beyond a
 * node's edge; where nodes overlap the nearest centre wins. `scale` is the one `screenRadius` draws with.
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
    const dx = point.x * view.k + view.x - px
    const dy = point.y * view.k + view.y - py
    const distance = Math.hypot(dx, dy)
    if (distance <= screenRadius(view, node, scale) + 3 && distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}
