/**
 * Body text helpers a renderer applies to a note's markdown before parsing it: `stripComments`
 * drops Obsidian's `%%comment%%` syntax, and (further down) `sliceNote` cuts the part of a note an
 * embed shows. Framework-free: text in, text out.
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
