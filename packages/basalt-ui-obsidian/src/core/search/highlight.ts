/**
 * `highlightSegments` — splits a display string (a hit's title or snippet) into matched/unmatched
 * runs against a search query, for a caller to render `<mark>` around. Framework-free: returns
 * plain data, no JSX, so the presentation layer (`VaultSearchPanel`) owns how a matched
 * segment actually renders.
 *
 * It marks what the search matches: words and query terms are split as MiniSearch splits them and
 * diacritic-folded on both sides, and a query term counts only at the start of a word. A typo hit
 * has no such start, so the caller passes the terms the index matched and those words are marked
 * whole. No `RegExp` is built from the query.
 */
import { foldDiacritics } from './fold-diacritics.js'

export type HighlightSegment = {
  readonly text: string
  readonly matched: boolean
}

/** MiniSearch's default separators, so a word here is a word in the index. */
const WORD = /[^\n\r\p{Z}\p{P}]+/gu

function fold(value: string): string {
  return foldDiacritics(value.toLowerCase())
}

/** Splits `text` into matched/unmatched segments. A word starting with a term of `query` is marked
 * that far; otherwise a word among `matchedTerms` (a search result's `terms`) is marked whole.
 * Relies on `foldDiacritics` being length-preserving (see its own doc) to map ranges found in the
 * folded text back onto the original, still-accented `text` unchanged. */
export function highlightSegments(
  text: string,
  query: string,
  matchedTerms: readonly string[] = [],
): HighlightSegment[] {
  const terms = fold(query).match(WORD) ?? []
  if (terms.length === 0 || text === '') return [{ text, matched: false }]

  const found = new Set(matchedTerms.map(fold))
  const matched = Array.from<boolean>({ length: text.length }).fill(false)

  for (const { 0: word, index } of fold(text).matchAll(WORD)) {
    const prefix = Math.max(0, ...terms.map((term) => (word.startsWith(term) ? term.length : 0)))
    const length = prefix === 0 && found.has(word) ? word.length : prefix
    matched.fill(true, index, Math.min(index + length, matched.length))
  }

  const segments: HighlightSegment[] = []
  let i = 0
  while (i < text.length) {
    const state = matched[i] ?? false
    let j = i + 1
    while (j < text.length && (matched[j] ?? false) === state) j += 1
    segments.push({ text: text.slice(i, j), matched: state })
    i = j
  }
  return segments
}
