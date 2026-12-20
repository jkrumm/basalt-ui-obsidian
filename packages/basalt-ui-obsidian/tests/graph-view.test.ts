import { describe, expect, test } from 'bun:test'

import type { GraphNode } from '../src/core/graph.js'
import {
  claimLabel,
  clearance,
  clampLabel,
  fitView,
  hitTest,
  labelSpots,
  placeTitles,
  roomScale,
  screenRadius,
  toScreen,
  toWorld,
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
    const at = (k: number) => screenRadius({ x: 0, y: 0, k }, node(16))
    expect(at(4)).toBeCloseTo(2 * at(1))
    expect(at(0.5)).toBeCloseTo(at(1) / 2)
  })

  test('screenRadius grows with degree and never drops under the size a shape reads at', () => {
    expect(screenRadius(view, node(9))).toBeGreaterThan(screenRadius(view, node(0)))
    expect(screenRadius({ x: 0, y: 0, k: 0.01 }, node(0))).toBe(4.5)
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
      { x: 90, y: 114, w: 40, h: 12 },
      { x: 70, y: 114, w: 40, h: 12 },
      { x: 90, y: 74, w: 40, h: 12 },
      { x: 70, y: 74, w: 40, h: 12 },
      { x: 80, y: 126, w: 40, h: 12 },
      { x: 80, y: 62, w: 40, h: 12 },
    ])
  })
})

describe('a tall box', () => {
  const square = [
    { x: -50, y: -50 },
    { x: 50, y: 50 },
  ]

  test('spreads the points down it, up to maxStretch', () => {
    const view = fitView(square, 140, 400, 20, { maxStretch: 1.8 })

    expect(view.k).toBeCloseTo(1)
    expect(view.stretch).toBeCloseTo(1.8)
    expect(toScreen(view, { x: 50, y: 50 })).toEqual({ x: 120, y: 290 })
  })

  test('keeps the shape of a graph in a wide box', () => {
    expect(fitView(square, 400, 140, 20, { maxStretch: 1.8 }).stretch).toBe(1)
  })

  test('toWorld undoes toScreen, and a zoom keeps the stretch', () => {
    const view = zoomAt({ x: 10, y: 20, k: 2, stretch: 1.5 }, 30, 40, 2, { min: 0.1, max: 10 })

    expect(view.stretch).toBe(1.5)
    expect(toWorld(view, toScreen(view, { x: 7, y: -3 }))).toEqual({ x: 7, y: -3 })
  })
})

describe('roomScale', () => {
  test('keeps dots whole with room to spare and shrinks them where notes crowd', () => {
    expect(roomScale(1500, 900, 40)).toBe(1)
    expect(roomScale(370, 680, 40)).toBe(0.35)
    expect(roomScale(650, 690, 37)).toBeCloseTo(0.47, 2)
    expect(roomScale(370, 450, 500)).toBe(0.35)
  })
})

describe('placeTitles', () => {
  const box = { width: 400, height: 400, line: 10 }
  const title = { dot: 0, w: 60, named: true, must: false }
  const own = { x: 200, y: 200, r: 5 }

  test('puts a title under its dot where nothing else is near', () => {
    expect(placeTitles([own], [title], box)).toEqual([
      { x: 170, y: 209, w: 60, h: 12, wrapped: false },
    ])
  })

  test('turns away from a spot another dot would claim', () => {
    const below = { x: 200, y: 232, r: 5 }
    const [placed] = placeTitles([own, below], [title], box)

    expect(placed?.y).toBeLessThan(own.y)
    expect(placed?.leader).toBeUndefined()
  })

  test('a named title with no spot beside its dot moves out on a leader line', () => {
    // A ring of dots just outside every adjacent spot, open straight down.
    const ring = [0, 45, 135, 180, 225, 270, 315].map((angle) => ({
      x: own.x + Math.cos((angle * Math.PI) / 180) * 24,
      y: own.y + Math.sin((angle * Math.PI) / 180) * 24,
      r: 5,
    }))
    const near = [
      { x: 168, y: 215, r: 5 },
      { x: 232, y: 215, r: 5 },
    ]
    const [placed] = placeTitles([own, ...ring, ...near], [title], box)

    expect(placed?.leader).toBeDefined()
    for (const dot of [...ring, ...near]) {
      expect(placed === undefined ? -1 : clearance(placed, dot)).toBeGreaterThanOrEqual(4)
    }
  })

  test('a title on a leader line sits closer to other dots than one beside its dot', () => {
    // Rows of dots 68 px apart: no gap holds a title with the room a spot beside a dot needs.
    const at = { x: 200, y: 200, r: 4 }
    const rows = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]
    const grid = rows.flatMap((j) =>
      rows.flatMap((i) => {
        if (i === 0 && j === 0) return []
        return [{ x: at.x + i * 30 + (j % 2 === 0 ? 0 : 15), y: at.y + j * 68, r: 3 }]
      }),
    )
    const [placed] = placeTitles([at, ...grid], [{ ...title, w: 90 }], { ...box, line: 16 })

    expect(placed?.leader).toBeDefined()
    for (const dot of grid) {
      expect(placed === undefined ? -1 : clearance(placed, dot)).toBeGreaterThanOrEqual(4)
    }
  })

  test('an unnamed title is dropped rather than read as another dot', () => {
    const below = { x: 200, y: 215, r: 5 }

    expect(placeTitles([own, below], [{ ...title, named: false }], box)).toEqual([undefined])
  })

  test('one that must show does, however crowded', () => {
    const crowd = Array.from({ length: 400 }, (_, i) => ({
      x: 10 + (i % 20) * 20,
      y: 10 + Math.floor(i / 20) * 20,
      r: 6,
    }))
    const [placed] = placeTitles(crowd, [{ ...title, dot: 210, must: true }], box)

    expect(placed).toBeDefined()
  })

  test('breaks a title over two lines where one finds no spot', () => {
    // Dots to the left and right, near enough that only a narrow title clears them.
    const sides = [
      { x: 160, y: 215, r: 5 },
      { x: 240, y: 215, r: 5 },
      { x: 200, y: 170, r: 5 },
    ]
    const wide = { dot: 0, w: 120, wrappedW: 50, named: true, must: false }

    expect(placeTitles([own, ...sides], [wide], box)[0]).toMatchObject({ wrapped: true, h: 22 })
  })

  test('never lays a title slid in from the side over its own dot', () => {
    const edge = { x: 396, y: 200, r: 5 }
    const crowd = [
      { x: 366, y: 214, r: 5 },
      { x: 366, y: 186, r: 5 },
    ]
    const [placed] = placeTitles([edge, ...crowd], [{ ...title, must: true }], box)

    expect(placed === undefined ? -1 : clearance(placed, edge)).toBeGreaterThanOrEqual(0)
  })
})
