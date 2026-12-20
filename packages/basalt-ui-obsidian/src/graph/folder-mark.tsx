/**
 * A folder's mark: a shape beside its colour, so the folder is not told by hue alone. The canvas, the
 * key and the settings list all draw from here, so one folder has one mark.
 */
import classes from './folder-mark.module.css'

export type FolderShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'plus' | 'ring'

/** By folder tone (`folderTone`), the biggest folder a circle; the vault root, with no tone, is a ring. */
const SHAPES: readonly FolderShape[] = ['circle', 'square', 'triangle', 'diamond', 'plus']

export function folderShape(tone: number | undefined): FolderShape {
  return (tone === undefined ? undefined : SHAPES[tone - 1]) ?? 'ring'
}

type Point = readonly [number, number]

/** A cross's arm: how far it reaches, and half its width. */
const ARM = 1.2
const HALF = 0.45

/** Corners in units of the dot's radius, each shape of about the circle's area. */
const OUTLINES: Record<Exclude<FolderShape, 'circle' | 'ring'>, readonly Point[]> = {
  square: [
    [-0.89, -0.89],
    [0.89, -0.89],
    [0.89, 0.89],
    [-0.89, 0.89],
  ],
  triangle: [
    [0, -1.45],
    [1.26, 0.73],
    [-1.26, 0.73],
  ],
  diamond: [
    [0, -1.3],
    [1.3, 0],
    [0, 1.3],
    [-1.3, 0],
  ],
  plus: [
    [-HALF, -ARM],
    [HALF, -ARM],
    [HALF, -HALF],
    [ARM, -HALF],
    [ARM, HALF],
    [HALF, HALF],
    [HALF, ARM],
    [-HALF, ARM],
    [-HALF, HALF],
    [-ARM, HALF],
    [-ARM, -HALF],
    [-HALF, -HALF],
  ],
}

/** The width of the ring's line, in units of the radius. */
const RING = 0.45

/** How far a shape reaches from its centre, in units of the radius: a focus ring clears it. */
export function markReach(shape: FolderShape): number {
  if (shape === 'circle' || shape === 'ring') return 1
  return Math.max(...OUTLINES[shape].map(([x, y]) => Math.hypot(x, y)))
}

/** Draws one note's mark on the canvas; `hole` fills a ring, so links do not run through it. */
export function drawFolderMark(
  ctx: CanvasRenderingContext2D,
  {
    shape,
    x,
    y,
    r,
    colour,
    hole,
  }: { shape: FolderShape; x: number; y: number; r: number; colour: string; hole: string },
): void {
  ctx.beginPath()
  if (shape === 'ring') {
    const width = Math.max(1.5, r * RING)
    ctx.arc(x, y, Math.max(0, r - width / 2), 0, Math.PI * 2)
    ctx.fillStyle = hole
    ctx.fill()
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.stroke()
    return
  }
  if (shape === 'circle') ctx.arc(x, y, r, 0, Math.PI * 2)
  else {
    OUTLINES[shape].forEach(([dx, dy], i) => {
      if (i === 0) ctx.moveTo(x + dx * r, y + dy * r)
      else ctx.lineTo(x + dx * r, y + dy * r)
    })
    ctx.closePath()
  }
  ctx.fillStyle = colour
  ctx.fill()
}

/** The same mark beside a folder's name. */
export function FolderMark({ tone }: { readonly tone: number | undefined }) {
  const shape = folderShape(tone)
  return (
    <svg
      className={classes.mark}
      data-tone={tone}
      data-shape={shape}
      viewBox="-1.5 -1.5 3 3"
      aria-hidden
      focusable="false"
    >
      {shape === 'circle' ? (
        <circle r={1} />
      ) : shape === 'ring' ? (
        <circle className={classes.ring} r={1 - RING / 2} strokeWidth={RING} />
      ) : (
        <polygon points={OUTLINES[shape].map((point) => point.join(',')).join(' ')} />
      )}
    </svg>
  )
}
