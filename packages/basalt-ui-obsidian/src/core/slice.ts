/**
 * Body text helpers a renderer applies to a note's markdown before parsing it: `stripComments`
 * drops Obsidian's `%%comment%%` syntax, and `sliceNote` cuts the part of a note an embed shows
 * (the whole note, one heading's section, or one block). Framework-free: text in, text out.
 */
import { FENCE_RE } from './text-utils.js'

const COMMENT_MARK = '%%'

/** Index of the next `%%` in `text` outside an inline code span, or -1. */
function nextCommentMark(text: string): number {
  let index = 0
  while (index < text.length) {
    if (text.startsWith(COMMENT_MARK, index)) return index
    if (text[index] === '`') {
      const close = text.indexOf('`', index + 1)
      if (close !== -1) {
        index = close + 1
        continue
      }
    }
    index += 1
  }
  return -1
}

/**
 * Removes Obsidian comments — `%%…%%`, inline or across lines and blank lines — from a note body,
 * leaving fenced code and inline code untouched. An opening `%%` that is never closed comments out
 * the rest of the body, as Obsidian does. A line left with nothing but the comment becomes blank, so
 * the surrounding markdown keeps its block structure.
 */
export function stripComments(body: string): string {
  const lines: string[] = []
  let inFence = false
  let inComment = false

  for (const line of body.split('\n')) {
    if (!inComment && FENCE_RE.test(line)) {
      inFence = !inFence
      lines.push(line)
      continue
    }
    if (inFence) {
      lines.push(line)
      continue
    }

    let kept = ''
    let rest = line
    let touched = inComment
    while (rest !== '') {
      if (inComment) {
        const close = rest.indexOf(COMMENT_MARK)
        if (close === -1) break
        inComment = false
        rest = rest.slice(close + COMMENT_MARK.length)
        continue
      }
      const open = nextCommentMark(rest)
      if (open === -1) {
        kept += rest
        break
      }
      kept += rest.slice(0, open)
      inComment = true
      touched = true
      rest = rest.slice(open + COMMENT_MARK.length)
    }

    lines.push(touched && kept.trim() === '' ? '' : kept)
  }

  return lines.join('\n')
}

const HEADING_LINE_RE = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/
const LIST_ITEM_RE = /^(\s*)(?:[-*+]|\d+[.)])[ \t]/

function normalizeHeading(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/** The indexes of the lines that are outside fenced code, so a heading or `^id` in a fence is no anchor. */
function proseLines(lines: readonly string[]): ReadonlySet<number> {
  const prose = new Set<number>()
  let inFence = false
  lines.forEach((line, index) => {
    if (FENCE_RE.test(line)) inFence = !inFence
    else if (!inFence) prose.add(index)
  })
  return prose
}

function sliceHeading(lines: readonly string[], heading: string): string | undefined {
  const prose = proseLines(lines)
  const wanted = normalizeHeading(heading)
  let start = -1
  let depth = 0
  for (const [index, line] of lines.entries()) {
    if (!prose.has(index)) continue
    const match = HEADING_LINE_RE.exec(line)
    if (match === null) continue
    const level = match[1]?.length ?? 0
    if (start === -1) {
      if (normalizeHeading(match[2] ?? '') === wanted) {
        start = index
        depth = level
      }
    } else if (level <= depth) {
      return lines.slice(start + 1, index).join('\n')
    }
  }
  return start === -1 ? undefined : lines.slice(start + 1).join('\n')
}

/** The lines of the block above `index`: blank lines skipped, then the run of non-blank lines. */
function blockAbove(lines: readonly string[], index: number): string[] | undefined {
  let end = index - 1
  while (end >= 0 && (lines[end] ?? '').trim() === '') end -= 1
  if (end < 0) return undefined
  let start = end
  while (start > 0 && (lines[start - 1] ?? '').trim() !== '') start -= 1
  return lines.slice(start, end + 1)
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

function sliceBlock(lines: readonly string[], id: string): string | undefined {
  const prose = proseLines(lines)
  const trailing = new RegExp(`(?:^|[ \\t])\\^${escapeRegExp(id)}[ \\t]*$`)
  const index = lines.findIndex((line, at) => prose.has(at) && trailing.test(line))
  if (index === -1) return undefined

  const line = lines[index] ?? ''
  const withoutMarker = line.replace(trailing, '')
  // `^id` alone on its line names the block above it.
  if (withoutMarker.trim() === '') return blockAbove(lines, index)?.join('\n')

  const item = LIST_ITEM_RE.exec(line)
  if (item !== null) {
    const indent = indentOf(line)
    const rest: string[] = []
    for (const next of lines.slice(index + 1)) {
      if (next.trim() === '' || indentOf(next) <= indent) break
      rest.push(next)
    }
    return [withoutMarker, ...rest].join('\n')
  }

  let start = index
  while (start > 0 && (lines[start - 1] ?? '').trim() !== '') start -= 1
  let end = index
  while (end < lines.length - 1 && (lines[end + 1] ?? '').trim() !== '') end += 1
  return [...lines.slice(start, index), withoutMarker, ...lines.slice(index + 1, end + 1)].join(
    '\n',
  )
}

/**
 * The part of a note body an embed shows. No `anchor`: the whole body. An anchor starting with `^`:
 * the block carrying that id (its marker removed). Any other anchor: the section under that heading,
 * up to the next heading of the same or a shallower depth, the heading line itself left to the
 * embed's title. `undefined` when the heading or the block is not in the body.
 */
export function sliceNote(body: string, anchor?: string): string | undefined {
  if (anchor === undefined || anchor.trim() === '') return body
  const lines = body.split('\n')
  const trimmed = anchor.trim()
  return trimmed.startsWith('^')
    ? sliceBlock(lines, trimmed.slice(1))
    : sliceHeading(lines, trimmed)
}
