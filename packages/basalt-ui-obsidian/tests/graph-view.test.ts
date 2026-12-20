import { describe, expect, test } from 'bun:test'

import type { GraphNode } from '../src/core/graph.js'
import {
  claimLabel,
  clampLabel,
  fitView,
  hitTest,
  labelSpots,
  screenRadius,
  toScreen,
  zoomAt,
} from '../src/graph/view.js'

const node = (degree: number): GraphNode => ({ path: 'a.md', title: 'a', folder: '', degree })

describe('fitView', () => {
  test('centres the points and keeps them inside the padding', () => {
    const view = fitView(
      [
        { x: -100, y: -50 },
        { x: 100, y: 50 },
      ],
      400,
      300,
      20,
    )

    expect(view.k).toBeCloseTo(1.8)
    expect(toScreen(view, { x: -100, y: -50 }).x).toBeCloseTo(20)
    expect(toScreen(view, { x: -100, y: -50 }).y).toBeCloseTo(60)
    expect(toScreen(view, { x: 0, y: 0 })).toEqual({ x: 200, y: 150 })
  })

  test('does not blow a tiny graph up past 5x', () => {
    expect(fitView([{ x: 0, y: 0 }], 800, 600).k).toBe(5)
  })

  test('an empty graph, or a box with no size, gives a usable view', () => {
    expect(fitView([], 400, 300)).toEqual({ x: 200, y: 150, k: 1 })
    expect(fitView([{ x: 5, y: 5 }], 0, 0).k).toBe(1)
  })
})

describe('fitView on a centre', () => {
  const star = [
    { x: 0, y: 0 },
    { x: 40, y: -10 },
    { x: -30, y: -60 },
    { x: 10, y: 30 },
  ]

  test('puts the centre in the middle of the canvas, whatever the spread around it', () => {
    const view = fitView(star, 842, 289, 24, { center: star[0], labelRoom: 24 })

    expect(toScreen(view, star[0] as { x: number; y: number })).toEqual({ x: 421, y: 144.5 })
  })

  test('keeps every point, and the title under the lowest, inside the canvas', () => {
    const view = fitView(star, 842, 289, 24, { center: star[0], labelRoom: 24 })

    for (const point of star) {
      const at = toScreen(view, point)
      expect(at.x).toBeGreaterThanOrEqual(24)
      expect(at.x).toBeLessThanOrEqual(842 - 24)
      expect(at.y).toBeGreaterThanOrEqual(24 - 1e-9)
      expect(at.y + 24).toBeLessThanOrEqual(289 - 24 + 1e-9)
    }
  })
})

describe('claimLabel', () => {
  test('refuses a box that overlaps a claimed one and records only what it accepts', () => {
    const taken: { x: number; y: number; w: number; h: number }[] = []

    expect(claimLabel(taken, { x: 0, y: 0, w: 50, h: 10 })).toBe(true)
    expect(claimLabel(taken, { x: 40, y: 5, w: 50, h: 10 })).toBe(false)
    expect(claimLabel(taken, { x: 50, y: 0, w: 50, h: 10 })).toBe(true)
    expect(claimLabel(taken, { x: 0, y: 10, w: 50, h: 10 })).toBe(true)
    expect(taken).toHaveLength(3)
  })
})

describe('clampLabel', () => {
  test('slides a title that overhangs either side back inside the canvas', () => {
    expect(clampLabel({ x: -30, y: 5, w: 80, h: 10 }, 400).x).toBe(0)
    expect(clampLabel({ x: 350, y: 5, w: 80, h: 10 }, 400).x).toBe(320)
  })

  test('leaves a title that fits where it is', () => {
    const box = { x: 100, y: 5, w: 80, h: 10 }

    expect(clampLabel(box, 400)).toBe(box)
  })
})

describe('zoomAt', () => {
  test('keeps the point under the pointer fixed', () => {
    const view = { x: 10, y: 20, k: 1 }
    const zoomed = zoomAt(view, 100, 80, 2, { min: 0.1, max: 10 })

    expect(zoomed.k).toBe(2)
    const world = { x: (100 - view.x) / view.k, y: (80 - view.y) / view.k }
    expect(toScreen(zoomed, world)).toEqual({ x: 100, y: 80 })
  })

  test('clamps to the limits', () => {
    const view = { x: 0, y: 0, k: 1 }

    expect(zoomAt(view, 0, 0, 100, { min: 0.5, max: 4 }).k).toBe(4)
    expect(zoomAt(view, 0, 0, 0.001, { min: 0.5, max: 4 }).k).toBe(0.5)
  })
})

describe('hitTest', () => {
  const nodes = [node(0), node(4)]
  const points = [
    { x: 0, y: 0 },
    { x: 30, y: 0 },
  ]
  const view = { x: 100, y: 100, k: 1 }

  test('finds the node under the pointer, with a little slack, and misses elsewhere', () => {
    expect(hitTest(nodes, points, view, 100, 100)).toBe(0)
    expect(hitTest(nodes, points, view, 130, 104)).toBe(1)
    expect(hitTest(nodes, points, view, 300, 300)).toBe(-1)
  })

  test('the nearer centre wins where nodes overlap', () => {
    const close = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
    ]

    expect(hitTest(nodes, close, view, 103, 100)).toBe(1)
    expect(hitTest(nodes, close, view, 101, 100)).toBe(0)
  })

  test('screenRadius grows with the root of the zoom once it magnifies', () => {
    const at = (k: number) => screenRadius({ x: 0, y: 0, k }, node(4))
    expect(at(4)).toBeCloseTo(2 * at(1))
    expect(at(0.5)).toBeCloseTo(at(1) / 2)
  })

  test('screenRadius grows with degree and never drops under 2 px', () => {
    expect(screenRadius(view, node(9))).toBeGreaterThan(screenRadius(view, node(0)))
    expect(screenRadius({ x: 0, y: 0, k: 0.01 }, node(0))).toBe(2)
  })
})

describe('labelSpots', () => {
  const at = { x: 100, y: 100 }

  test('a title that may be dropped has one spot, under the node', () => {
    expect(labelSpots(at, 10, 40, 12, false)).toEqual([{ x: 80, y: 114, w: 40, h: 12 }])
  })

  test('a named title may also go over, beside or off a corner of the node', () => {
    expect(labelSpots(at, 10, 40, 12, true)).toEqual([
      { x: 80, y: 114, w: 40, h: 12 },
      { x: 80, y: 74, w: 40, h: 12 },
      { x: 114, y: 94, w: 40, h: 12 },
      { x: 46, y: 94, w: 40, h: 12 },
      { x: 109.5, y: 109.5, w: 40, h: 12 },
      { x: 50.5, y: 109.5, w: 40, h: 12 },
      { x: 109.5, y: 78.5, w: 40, h: 12 },
      { x: 50.5, y: 78.5, w: 40, h: 12 },
      { x: 80, y: 126, w: 40, h: 12 },
      { x: 80, y: 62, w: 40, h: 12 },
    ])
  })
})
