import { describe, expect, test } from 'bun:test'

import type { GraphNode } from '../src/core/graph.js'
import { fitView, hitTest, screenRadius, toScreen, zoomAt } from '../src/graph/view.js'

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

  test('does not blow a tiny graph up past 2.5x', () => {
    expect(fitView([{ x: 0, y: 0 }], 800, 600).k).toBe(2.5)
  })

  test('an empty graph, or a box with no size, gives a usable view', () => {
    expect(fitView([], 400, 300)).toEqual({ x: 200, y: 150, k: 1 })
    expect(fitView([{ x: 5, y: 5 }], 0, 0).k).toBe(1)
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

  test('screenRadius grows with degree and never drops under 2 px', () => {
    expect(screenRadius(view, node(9))).toBeGreaterThan(screenRadius(view, node(0)))
    expect(screenRadius({ x: 0, y: 0, k: 0.01 }, node(0))).toBe(2)
  })
})
