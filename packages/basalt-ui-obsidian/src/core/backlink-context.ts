/**
 * The context line of a backlink: the sentence of the LINKING note around the link. It lives in the
 * core so a server can compute it from note bodies and hand the result to `Backlinks`.
 */
import { WIKILINK_RE } from './links.js'
import type { VaultLink } from './types.js'

/** How far (characters) a context window reaches on each side of `link.raw`'s occurrence before
 * trimming inward to the nearest sentence boundary — generous enough to usually contain a full
 * sentence on both sides without pulling in an unrelated paragraph. */
const CONTEXT_RADIUS = 120

/** Matches a sentence-ending `.`/`!`/`?` followed by whitespace or the string's end. */
const SENTENCE_END_RE = /[.!?](?=\s|$)/g

function flattenContextWikilink(
  _full: string,
  target: string | undefined,
  _anchor: string | undefined,
  alias: string | undefined,
): string {
  const aliasText = alias !== undefined ? alias.slice(1).trim() : ''
  if (aliasText !== '') return aliasText
  const targetText = (target ?? '').trim()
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
    // A match inside an earlier tag (a wikilink in an attribute) is gone with that tag.
    if (index < cursor) continue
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

/** Strips the markdown syntax a sentence-length window can plausibly contain. Not a full
 * flattener — tables, fenced code, … don't survive a short window intact anyway, and a "Linked
 * mentions" context line never needs to render them. */
function stripContextMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images -> alt text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links -> link text
    .replace(/^#{1,6}\s+/, '') // heading marker
    .replace(/(\*\*\*|\*\*|\*|___|__|_|~~|`)/g, '') // emphasis/strikethrough/code markers
    .replace(/^\s*>+\s?/, '') // blockquote marker
    .replace(/^\s*[-*+]\s+/, '') // unordered list marker
    .replace(/^\s*\d+\.\s+/, '') // ordered list marker
    .replace(/\s+/g, ' ')
    .trim()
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
  // The first occurrence that is a wikilink of its own: `link.raw` may also sit inside an embed
  // (`![[X]]`), which the flatten pass reads as one match from an earlier index.
  let flat: ReturnType<typeof flattenBody>
  for (let from = 0; flat === undefined;) {
    const matchIndex = sourceBody.indexOf(link.raw, from)
    if (matchIndex === -1) return undefined
    flat = flattenBody(sourceBody, matchIndex)
    from = matchIndex + 1
  }

  const { text: flatBody, start: matchStart, end: matchEnd } = flat
  const windowStart = Math.max(0, matchStart - CONTEXT_RADIUS)
  const windowEnd = Math.min(flatBody.length, matchEnd + CONTEXT_RADIUS)
  const windowText = flatBody.slice(windowStart, windowEnd)

  const relativeStart = matchStart - windowStart
  const relativeEnd = matchEnd - windowStart
  const boundaries = sentenceBoundaryIndices(windowText)

  const leftBoundary =
    windowStart > 0 ? boundaries.filter((index) => index < relativeStart).at(-1) : undefined
  const rightBoundary =
    windowEnd < flatBody.length ? boundaries.find((index) => index >= relativeEnd) : undefined

  const leftCut = leftBoundary !== undefined ? leftBoundary + 1 : 0
  const rightCut = rightBoundary !== undefined ? rightBoundary + 1 : windowText.length

  const snippet = stripContextMarkdown(windowText.slice(leftCut, rightCut))
  return snippet === '' ? undefined : snippet
}
