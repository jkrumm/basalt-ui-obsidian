/**
 * Body text helpers a renderer applies to a note's markdown before parsing it: `stripComments`
 * drops Obsidian's `%%comment%%` syntax, `sliceNote` cuts the part of a note an embed shows
 * (the whole note, one heading's section, or one block), and `previewBody` cuts the opening a link
 * preview shows. Framework-free: text in, text out.
 */
import { HEADING_RE } from './headings.js'
import { headingText } from './slug.js'
import { fenceTracker, INLINE_CODE_RE } from './text-utils.js'

const COMMENT_MARK = '%%'
const CODE_SPAN_AT_RE = new RegExp(INLINE_CODE_RE.source, 'y')

/** A line that starts a block of its own, so no code span reaches into it. */
const NEW_BLOCK_RE = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)]|#{1,6})[ \t]/

function quoteDepth(line: string): number {
  return (/^(?:\s*>)*/.exec(line)?.[0] ?? '').split('>').length - 1
}

/** The lines after `index` that are still its paragraph, each with its leading newline. */
function paragraphAfter(lines: readonly string[], index: number): string {
  const first = lines[index] ?? ''
  if (HEADING_RE.test(first)) return ''
  let tail = ''
  for (const line of lines.slice(index + 1)) {
    if (line.trim() === '' || NEW_BLOCK_RE.test(line) || fenceTracker()(line)) break
    if (quoteDepth(line) > quoteDepth(first)) break
    tail += `\n${line}`
  }
  return tail
}

/**
 * Removes Obsidian comments — `%%…%%`, inline or across lines and blank lines — from a note body,
 * leaving fenced code and inline code untouched; a code span may wrap onto the next lines of its
 * paragraph. An opening `%%` that is never closed comments out the rest of the body, as Obsidian
 * does. A line left with nothing but the comment becomes blank, so the surrounding markdown keeps its
 * block structure.
 */
export function stripComments(body: string): string {
  const source = body.split('\n')
  const lines: string[] = []
  const fenced = fenceTracker()
  let inComment = false
  // Characters of the coming lines that belong to a code span opened on an earlier one.
  let codeLeft = 0

  for (const [index, line] of source.entries()) {
    if (!inComment && codeLeft === 0 && fenced(line)) {
      lines.push(line)
      continue
    }

    let at = Math.min(codeLeft, line.length)
    let kept = line.slice(0, at)
    let touched = inComment
    codeLeft = Math.max(codeLeft - at - 1, 0)

    while (at < line.length) {
      if (inComment) {
        const close = line.indexOf(COMMENT_MARK, at)
        if (close === -1) break
        inComment = false
        at = close + COMMENT_MARK.length
      } else if (line.startsWith(COMMENT_MARK, at)) {
        inComment = true
        touched = true
        at += COMMENT_MARK.length
      } else if (line[at] === '`') {
        CODE_SPAN_AT_RE.lastIndex = at
        // An unpaired run is text as a whole; its later backticks open nothing.
        const span =
          CODE_SPAN_AT_RE.exec(line + paragraphAfter(source, index))?.[0] ??
          /^`+/.exec(line.slice(at))?.[0] ??
          '`'
        const end = at + span.length
        kept += line.slice(at, end)
        if (end > line.length) codeLeft = end - line.length - 1
        at = end
      } else {
        kept += line[at]
        at += 1
      }
    }

    lines.push(touched && kept.trim() === '' ? '' : kept)
  }

  return lines.join('\n')
}

const LIST_ITEM_RE = /^(\s*)(?:[-*+]|\d+[.)])[ \t]/

function normalizeHeading(text: string): string {
  return headingText(text).replace(/\s+/g, ' ').toLowerCase()
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/** The indexes of the lines that are outside fenced code, so a heading or `^id` in a fence is no anchor. */
function proseLines(lines: readonly string[]): ReadonlySet<number> {
  const prose = new Set<number>()
  const fenced = fenceTracker()
  lines.forEach((line, index) => {
    if (!fenced(line)) prose.add(index)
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
    const match = HEADING_RE.exec(line)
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

/** A link or footnote definition line: `[label]: …` or `[^id]: …`. */
const DEFINITION_RE = /^ {0,3}\[((?:\\.|[^\]\\])+)\]:/
/** Anything a definition could answer: `[^id]`, `[label]`, the label of `[text][label]`. */
const REFERENCE_RE = /\[((?:\\.|[^[\]\\])+)\]/g
const TITLE_LINE_RE = /^\s+["'(]/
const INDENTED_RE = /^(?: {4}|\t)/

function labelKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Every definition of `text` by its label, with its continuation lines; the first of a label wins. */
function definitionsOf(text: string): ReadonlyMap<string, string> {
  const lines = text.split('\n')
  const prose = proseLines(lines)
  const definitions = new Map<string, string>()
  lines.forEach((line, index) => {
    const label = prose.has(index) ? DEFINITION_RE.exec(line)?.[1] : undefined
    if (label === undefined || definitions.has(labelKey(label))) return
    const block = [line]
    for (let at = index + 1; at < lines.length; at++) {
      const next = lines[at] ?? ''
      if (DEFINITION_RE.test(next)) break
      if (label.startsWith('^')) {
        // A blank line stays in the footnote only before a line indented as its next paragraph.
        const following = lines.slice(at).find((other) => other.trim() !== '') ?? ''
        const goesOn = next.trim() === '' ? INDENTED_RE.test(following) : /^\s/.test(next)
        if (!goesOn) break
      } else if (!TITLE_LINE_RE.test(next)) break
      block.push(next)
    }
    definitions.set(labelKey(label), block.join('\n'))
  })
  return definitions
}

/** `part` followed by the definitions of `body` it refers to and does not hold itself. */
function withDefinitions(part: string, body: string): string {
  const all = definitionsOf(body)
  if (all.size === 0) return part
  const held = new Set(definitionsOf(part).keys())
  const added: string[] = []
  const texts = [part]
  for (const text of texts) {
    for (const match of text.matchAll(REFERENCE_RE)) {
      const key = labelKey(match[1] ?? '')
      const definition = all.get(key)
      if (definition === undefined || held.has(key)) continue
      held.add(key)
      added.push(definition)
      // A footnote may refer to another one.
      texts.push(definition)
    }
  }
  return added.length === 0 ? part : `${part}\n\n${added.join('\n\n')}`
}

/** The most characters a link preview shows, reached only at a block end (its first block is always shown). */
export const PREVIEW_LIMIT = 700

/** The blocks of `text`: runs of lines split at blank lines, a blank line inside a fence splitting nothing. */
function blocksOf(text: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  const fenced = fenceTracker()
  for (const line of text.split('\n')) {
    if (!fenced(line) && line.trim() === '') {
      if (current.length > 0) blocks.push(current.join('\n'))
      current = []
      continue
    }
    current.push(line)
  }
  if (current.length > 0) blocks.push(current.join('\n'))
  return blocks
}

/**
 * The opening a link preview shows: the part `sliceNote` cuts for the link's anchor, comments
 * removed; without an anchor, also a leading H1 that repeats `title`. Whole blocks only: the first block is always shown, then each next one while the text
 * stays within `PREVIEW_LIMIT`. `undefined` when the anchor names no part of the body, or that part is blank.
 */
export function previewBody(body: string, anchor?: string, title?: string): string | undefined {
  const stripped = stripComments(body)
  // The panel draws the title itself. An anchor may name that very heading, so only the whole note drops it.
  const whole = anchor === undefined || anchor.trim() === ''
  const text =
    whole && title !== undefined
      ? stripDuplicateLeadingHeading(stripped, title)
      : cutNote(stripped, anchor)
  if (text === undefined) return undefined
  const [first, ...rest] = blocksOf(text)
  if (first === undefined) return undefined
  let shown = first
  for (const block of rest) {
    const next = `${shown}\n\n${block}`
    if (next.length > PREVIEW_LIMIT) break
    shown = next
  }
  return withDefinitions(shown, stripped)
}

/** A leading Markdown inline image (`![alt](src)`), matched so it can be stripped from a heading's
 * text before comparing it to the note title — some notes prefix the H1 with an inline icon. */
const LEADING_IMAGE_RE = /^!\[[^\]]*\]\([^)]*\)\s*/

/** A body's leading ATX H1 line (`# …`), captured up to (excluding) its trailing newline. Only
 * matches at the very start of the string — a later `#`-heading mid-document is untouched, and
 * `## ` (or deeper) never matches since the space is required immediately after the single `#`. */
const LEADING_H1_RE = /^# +([^\n]*)\n?/

/** Trim, collapse internal whitespace, and lowercase — the same normalization on both sides of the
 * title comparison, so trivial formatting differences (extra spaces, case) don't defeat the match. */
function normalizeHeadingText(raw: string): string {
  return raw.replace(LEADING_IMAGE_RE, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * The note view and the link preview each draw `note.title` above the body — when the body's own
 * first line is an identical H1 (optionally led by an inline icon image), Markdown would render it
 * a second time. Strips exactly that leading heading line (plus one following blank line) when its
 * normalized text matches the note title; otherwise returns `body` untouched, including when the
 * body opens with a DIFFERENT heading (H1 or otherwise) that isn't a duplicate.
 */
export function stripDuplicateLeadingHeading(body: string, title: string): string {
  const withoutLeadingBlankLines = body.replace(/^\s*\n+/, '')
  const match = LEADING_H1_RE.exec(withoutLeadingBlankLines)
  if (match === null) return body
  const headingText = normalizeHeadingText(match[1] ?? '')
  if (headingText !== normalizeHeadingText(title)) return body
  return withoutLeadingBlankLines.slice(match[0].length).replace(/^\s*\n+/, '')
}

/** The lines of `body` that `anchor` names, as `sliceNote` documents. */
function cutNote(body: string, anchor?: string): string | undefined {
  if (anchor === undefined || anchor.trim() === '') return body
  const lines = body.split('\n')
  const trimmed = anchor.trim()
  return trimmed.startsWith('^')
    ? sliceBlock(lines, trimmed.slice(1))
    : sliceHeading(lines, trimmed)
}

/**
 * The part of a note body an embed shows. No `anchor`: the whole body. An anchor starting with `^`:
 * the block carrying that id (its marker removed). Any other anchor: the section under that heading,
 * up to the next heading of the same or a shallower depth, the heading line itself left to the
 * embed's title. The link and
 * footnote definitions the part refers to follow it. `undefined` when the heading or the block is not in the body.
 */
export function sliceNote(body: string, anchor?: string): string | undefined {
  const part = cutNote(body, anchor)
  return part === undefined || part === body ? part : withDefinitions(part, body)
}
