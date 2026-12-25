/**
 * The context line of a backlink: the sentence of the LINKING note around the link. It lives in the
 * core so a server can compute it from note bodies and hand the result to `Backlinks`.
 */
import { WIKILINK_RE } from './links.js'
import { maskCode } from './text-utils.js'
import type { VaultLink } from './types.js'

/** How far (characters) a context window reaches on each side of `link.raw`'s occurrence before
 * trimming inward to the nearest sentence boundary — generous enough to usually contain a full
 * sentence on both sides. The window never leaves the link's own block. */
const CONTEXT_RADIUS = 120

/** Matches a sentence-ending `.`/`!`/`?` followed by whitespace or the string's end. */
const SENTENCE_END_RE = /[.!?](?=\s|$)/g

function flattenContextWikilink(
  _full: string,
  target: string | undefined,
  anchor: string | undefined,
  alias: string | undefined,
): string {
  const aliasText = alias !== undefined ? alias.slice(1).trim() : ''
  if (aliasText !== '') return aliasText
  const targetText = (target ?? '').trim()
  if (targetText === '') return anchor?.slice(1).trim() ?? ''
  const slashIndex = targetText.lastIndexOf('/')
  return slashIndex === -1 ? targetText : targetText.slice(slashIndex + 1)
}

/** HTML comments and tags (`<br>`, `<span class="x">`, `</div>`). A name must end at whitespace or `>`, and
 * attributes never cross a bracket or a line, so a stray `<` in prose or a tag around a wikilink never
 * swallows the link; an autolink `<https://…>` is not a tag. */
const MARKUP_TAG_RE =
  /<!--[\s\S]*?-->|<\/?(?![A-Za-z][A-Za-z0-9+.-]*:)[A-Za-z][\w-]*(?:\s[^<>[\]\n]*)?\/?>/g

/** Wikilinks and markup tags, matched in one pass so a tag-shaped alias is not torn apart. */
const FLATTEN_RE = new RegExp(`${WIKILINK_RE.source}|${MARKUP_TAG_RE.source}`, 'g')

/**
 * Flattens every wikilink in `body` to its display text and drops markup tags, BEFORE any window is
 * cut, so a window edge or a sentence boundary can never land inside a `[[…]]` and leave a
 * bracket fragment behind. Returns the flat text plus where the link that starts at `matchIndex` in
 * the source now sits, or `undefined` when no wikilink starts there.
 */
function flattenBody(
  body: string,
  matchIndex: number,
): { text: string; start: number; end: number } | undefined {
  let text = ''
  let cursor = 0
  let start = -1
  let end = -1

  for (const match of body.matchAll(FLATTEN_RE)) {
    const index = match.index ?? 0
    text += body.slice(cursor, index)
    cursor = index + match[0].length
    const isWikilink = match[0].includes('[[')
    const flat = isWikilink ? flattenContextWikilink(match[0], match[1], match[2], match[3]) : ''
    if (index === matchIndex) start = text.length
    text += flat
    if (index === matchIndex) end = text.length
  }
  text += body.slice(cursor)

  return start === -1 ? undefined : { text, start, end }
}

const WORD_RE = /[\p{L}\p{N}]/u

/** Strips the inline markdown a sentence can plausibly contain; block markers are already gone
 * (`blockAround`). Table pipes only in a table row: elsewhere a `|` is prose. */
function stripContextMarkdown(text: string, tableRow: boolean): string {
  return (
    (tableRow ? text.replace(/\|/g, ' ') : text)
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images -> alt text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links -> link text
      // Emphasis, strikethrough and code markers. An underscore inside a word and a `*` between
      // spaces are text; any other mark goes, also one whose partner the window cut off.
      .replace(/~~|`|_+|\*+/g, (mark, at: number, whole: string) => {
        const before = whole.charAt(at - 1)
        const after = whole.charAt(at + mark.length)
        const inWord = mark.startsWith('_') && WORD_RE.test(before) && WORD_RE.test(after)
        const spaced = mark === '*' && /\s/.test(before) && /\s/.test(after)
        return inWord || spaced ? mark : ''
      })
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** A line that starts a block of its own: heading, list item, table row or quote. */
const BLOCK_START_RE = /^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|\||>)/
/** A block no following line continues. */
const ONE_LINE_BLOCK_RE = /^\s*(#{1,6}\s|\|)/
/** The markers that open a block: quote and callout tag, heading, list bullet and task box. */
const BLOCK_MARKER_RE =
  /^\s*(?:>+\s*(?:\[![\w-]+\][+-]?\s*)?)?(?:#{1,6}\s+|(?:[-*+]|\d+\.)\s+(?:\[.\]\s+)?)?/

/** The paragraph, list item, heading or table row of `text` that holds the character at `at`. A
 * sentence never crosses one, so the context never runs into the list or table next to it. */
function blockAround(text: string, at: number): { start: number; end: number } {
  let start = 0
  let end = 0
  let closed = true
  let offset = 0
  for (const line of text.split('\n')) {
    const blank = line.trim() === ''
    if (closed || blank || BLOCK_START_RE.test(line)) {
      if (offset > at) break
      start = offset
    }
    closed = blank || ONE_LINE_BLOCK_RE.test(line)
    end = offset + line.length
    offset = end + 1
  }
  return { start, end }
}

/** Indices of `SENTENCE_END_RE` matches within `text`, in order. */
function sentenceBoundaryIndices(text: string): number[] {
  const indices: number[] = []
  for (const match of text.matchAll(SENTENCE_END_RE)) {
    if (match.index !== undefined) indices.push(match.index)
  }
  return indices
}

/**
 * Extracts the sentence(s) surrounding `link`'s raw occurrence in `sourceBody` — the context a
 * human reading the LINKING note would see around the link, not the target page's own display
 * text. Returns `undefined` when `link.raw` cannot be located verbatim in `sourceBody` (a body
 * fetched in a different normalization than what produced `link.raw`, or a test fixture with an
 * empty body), so the caller can fall back to something honest instead of an empty snippet.
 */
export function extractBacklinkContext(sourceBody: string, link: VaultLink): string | undefined {
  // Found in the masked body, so a code example of the link is never quoted.
  const searchable = maskCode(sourceBody)
  // The first occurrence that is a wikilink of its own: `link.raw` may also sit inside an embed
  // (`![[X]]`), which the flatten pass reads as one match from an earlier index.
  let flat: ReturnType<typeof flattenBody>
  for (let from = 0; flat === undefined;) {
    const matchIndex = searchable.indexOf(link.raw, from)
    if (matchIndex === -1) return undefined
    flat = flattenBody(sourceBody, matchIndex)
    from = matchIndex + 1
  }

  const { text: flatBody, start: matchStart, end: matchEnd } = flat
  const block = blockAround(flatBody, matchStart)
  const blockText = flatBody.slice(block.start, block.end)
  const marker = BLOCK_MARKER_RE.exec(blockText)?.[0].length ?? 0
  const from = Math.min(block.start + marker, matchStart)
  const windowStart = Math.max(from, matchStart - CONTEXT_RADIUS)
  const windowEnd = Math.min(block.end, matchEnd + CONTEXT_RADIUS)
  const windowText = flatBody.slice(windowStart, windowEnd)

  const relativeStart = matchStart - windowStart
  const relativeEnd = matchEnd - windowStart
  const boundaries = sentenceBoundaryIndices(windowText)

  const leftBoundary = boundaries.filter((index) => index < relativeStart).at(-1)
  const rightBoundary = boundaries.find((index) => index >= relativeEnd)

  let leftCut = 0
  let prefix = ''
  if (windowStart > from) {
    if (leftBoundary !== undefined) leftCut = leftBoundary + 1
    else {
      // No sentence starts here: begin at the next whole word and say the start is missing.
      const space = windowText.slice(0, relativeStart).search(/\s/)
      leftCut = space === -1 ? 0 : space + 1
      prefix = '…'
    }
  }
  let rightCut = windowText.length
  let suffix = ''
  if (windowEnd < block.end) {
    if (rightBoundary !== undefined) rightCut = rightBoundary + 1
    else {
      const tail = /\s+\S*$/.exec(windowText.slice(relativeEnd))
      if (tail !== null) rightCut = relativeEnd + tail.index
      suffix = '…'
    }
  }

  const snippet = stripContextMarkdown(
    windowText.slice(leftCut, rightCut),
    blockText.trimStart().startsWith('|'),
  )
  return snippet === '' ? undefined : `${prefix}${snippet}${suffix}`
}
