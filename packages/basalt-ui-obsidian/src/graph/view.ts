/**
 * The maths of `VaultGraph`'s camera, kept apart from the component so it runs, and is tested,
 * without a canvas. A view maps layout units ("world") to canvas pixels: `screen = world * k + (x, y)`.
 */
import { nodeRadius } from '../core/graph.js'
import type { GraphNode, GraphPoint } from '../core/graph.js'

export type GraphView = { readonly x: number; readonly y: number; readonly k: number }

/** The most a fitted view magnifies: a graph of three notes should not fill the screen. */
const MAX_FIT = 2.5
/** How far the reader may zoom out and in, relative to the fitted view. */
export const MIN_ZOOM = 0.4
export const MAX_ZOOM = 12

/** A view that centres every point in a `width` x `height` canvas with `pad` pixels to spare. */
export function fitView(
  points: readonly GraphPoint[],
  width: number,
  height: number,
  pad = 24,
): GraphView {
  if (points.length === 0 || width <= 0 || height <= 0) return { x: width / 2, y: height / 2, k: 1 }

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

export function toScreen(view: GraphView, point: GraphPoint): GraphPoint {
  return { x: point.x * view.k + view.x, y: point.y * view.k + view.y }
}

/** A node's radius on screen, never under 2 px so a hub's neighbours stay visible zoomed out. */
export function screenRadius(view: GraphView, node: GraphNode): number {
  return Math.max(2, nodeRadius(node.degree) * view.k)
}

/**
 * The node under the canvas point (`px`, `py`), or `-1`. The pointer gets 3 px of slack beyond a
 * node's edge; where nodes overlap the nearest centre wins.
 */
export function hitTest(
  nodes: readonly GraphNode[],
  points: readonly GraphPoint[],
  view: GraphView,
  px: number,
  py: number,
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
    if (distance <= screenRadius(view, node) + 3 && distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}
