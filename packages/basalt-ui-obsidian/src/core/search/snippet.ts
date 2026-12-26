/**
 * `buildSnippet` — a short excerpt of a note's plain-text body around the first hit on a query, for
 * display under a search result. Framework-free (no React) so it lives here rather than in
 * `basalt-ui-obsidian`'s `useVaultSearch`, which used to carry its own, weaker duplicate of this
 * logic (`toPlainText`/`snippetFrom`) — the divergence between that and `stripMarkdownToText` (used
 * for the indexed `text` field) was exactly why raw markdown leaked into snippets. One
 * implementation now backs both the index and the display snippet.
 */
import { foldDiacritics } from './fold-diacritics.js'
import { stripMarkdownToText } from './strip-markdown.js'

const SNIPPET_LENGTH = 140
const SNIPPET_LEAD = 40
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u

/**
 * Drops a leading occurrence of the note's own `title` from `text` — many notes open with an H1
 * that repeats the frontmatter title, which after `stripMarkdownToText` left every snippet starting
 * with "Peptide Persönliche Wissensbasis…" (title, then the real body). Diacritic-folded and
 * case-insensitive so this also catches a title written with different accenting.
 *
 * Tries the full title first, then the title with a trailing parenthetical stripped (`"Collagen
 * peptides (oral) + Vitamin C"` -> `"Collagen peptides + Vitamin C"`) — a common pattern where the
 * frontmatter title carries a qualifier the H1 doesn't repeat.
 */
function dropLeadingTitle(text: string, title: string): string {
  const trimmedTitle = title.trim()
  if (trimmedTitle === '') return text

  const foldedText = foldDiacritics(text.toLowerCase())
  const candidates = [trimmedTitle, trimmedTitle.replace(/\s*\([^)]*\)/g, '').trim()]

  for (const candidate of candidates) {
    if (candidate === '') continue
    const prefix = foldDiacritics(candidate.toLowerCase())
    if (foldedText.startsWith(prefix) && !WORD_CHAR_RE.test(foldedText.charAt(prefix.length))) {
      return text.slice(candidate.length).trimStart()
    }
  }

  return text
}

/** Where the first query term found in `text` starts a word — the hit a prefix search makes. Falls
 * back to a match inside a word, and is -1 when no term occurs at all (a title or typo hit). */
function findHit(text: string, query: string): number {
  const terms = query
    .split(/[\s\p{P}]+/u)
    .map((term) => foldDiacritics(term.toLowerCase()))
    .filter((term) => term !== '')

  for (const term of terms) {
    for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
      if (at === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(at - 1))) return at
    }
  }
  for (const term of terms) {
    const at = text.indexOf(term)
    if (at !== -1) return at
  }
  return -1
}

/** A short excerpt of `body`'s plain text around the first hit on `query`, or its start when
 * there's no match. Diacritic-folded so a query typed without accents (`Ernahrung`) still centers
 * the excerpt on the accented match (`Ernährung`) instead of falling back to the note's start. */
export function buildSnippet(body: string, title: string, query: string): string | undefined {
  return snippetOfText(stripMarkdownToText(body), title, query)
}

/** `buildSnippet` over a body already stripped by `stripMarkdownToText`, for a caller that keeps it. */
export function snippetOfText(stripped: string, title: string, query: string): string | undefined {
  const text = dropLeadingTitle(stripped, title)
  if (text === '') return undefined

  const matchAt = findHit(foldDiacritics(text.toLowerCase()), query)

  const start = matchAt === -1 ? 0 : Math.max(0, matchAt - SNIPPET_LEAD)
  const excerpt = text.slice(start, start + SNIPPET_LENGTH).trim()
  return start > 0 ? `…${excerpt}` : excerpt
}
