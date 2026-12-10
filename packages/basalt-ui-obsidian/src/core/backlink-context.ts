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

/** The shared wikilink shape, as its own RegExp so `lastIndex` state stays off the shared object. A
 * context snippet only flattens `[[...]]` to display text, it resolves nothing. */
const CONTEXT_WIKILINK_RE = new RegExp(WIKILINK_RE.source, 'g')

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

/** Strips the markdown syntax a sentence-length window can plausibly contain. Not a full
 * flattener — tables, fenced code, … don't survive a short window intact anyway, and a "Linked
 * mentions" context line never needs to render them. */
function stripContextMarkdown(text: string): string {
  return text
    .replace(CONTEXT_WIKILINK_RE, flattenContextWikilink)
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
  const matchIndex = sourceBody.indexOf(link.raw)
  if (matchIndex === -1) return undefined

  const matchEnd = matchIndex + link.raw.length
  const windowStart = Math.max(0, matchIndex - CONTEXT_RADIUS)
  const windowEnd = Math.min(sourceBody.length, matchEnd + CONTEXT_RADIUS)
  const windowText = sourceBody.slice(windowStart, windowEnd)

  const relativeStart = matchIndex - windowStart
  const relativeEnd = relativeStart + link.raw.length
  const boundaries = sentenceBoundaryIndices(windowText)

  const leftBoundary =
    windowStart > 0 ? boundaries.filter((index) => index < relativeStart).at(-1) : undefined
  const rightBoundary =
    windowEnd < sourceBody.length ? boundaries.find((index) => index >= relativeEnd) : undefined

  const leftCut = leftBoundary !== undefined ? leftBoundary + 1 : 0
  const rightCut = rightBoundary !== undefined ? rightBoundary + 1 : windowText.length

  const snippet = stripContextMarkdown(windowText.slice(leftCut, rightCut))
  return snippet === '' ? undefined : snippet
}
