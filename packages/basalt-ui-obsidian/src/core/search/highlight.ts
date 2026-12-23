/**
 * `highlightSegments` — splits a display string (a hit's title or snippet) into matched/unmatched
 * runs against a search query, for a caller to render `<mark>` around. Framework-free: returns
 * plain data, no JSX, so the presentation layer (`VaultSearchPanel`) owns how a matched
 * segment actually renders.
 *
 * It marks what the search matches: words and query terms are split as MiniSearch splits them and
 * diacritic-folded on both sides, and a query term counts only at the start of a word. A typo hit
 * has no such start, so the caller passes the words the index matched without a prefix and those are
 * marked whole. No `RegExp` is built from the query.
 */
import { foldWord } from './fold-diacritics.js'

export type HighlightSegment = {
  readonly text: string
  readonly matched: boolean
}

/** MiniSearch's default separators, so a word here is a word in the index. */
const WORD = /[^\n\r\p{Z}\p{P}]+/gu

/** Splits `text` into matched/unmatched segments. A word among `wholeWords` (a hit's `terms`) is
 * marked whole; any other word starting with a term of `query` is marked that far.
 * Relies on `foldDiacritics` being length-preserving (see its own doc) to map ranges found in the
 * folded text back onto the original, still-accented `text` unchanged. */
export function highlightSegments(
  text: string,
  query: string,
  wholeWords: readonly string[] = [],
): HighlightSegment[] {
  const terms = foldWord(query).match(WORD) ?? []
  if (terms.length === 0 || text === '') return [{ text, matched: false }]

  const found = new Set(wholeWords.map(foldWord))
  const matched = Array.from<boolean>({ length: text.length }).fill(false)

  for (const { 0: word, index } of foldWord(text).matchAll(WORD)) {
    const prefix = Math.max(0, ...terms.map((term) => (word.startsWith(term) ? term.length : 0)))
    const length = found.has(word) ? word.length : prefix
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
