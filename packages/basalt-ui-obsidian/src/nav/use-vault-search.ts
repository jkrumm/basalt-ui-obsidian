/**
 * useVaultSearch — a MiniSearch index over the vault's notes (via `basalt-ui-obsidian/core/search`),
 * built lazily and ONCE per `index`/`searchIndex` identity through `useMemo`, never rebuilt per
 * keystroke. Typing is debounced so `search()` only runs once input settles.
 *
 * `VaultMiniSearch` is deliberately spelled as `ReturnType<typeof buildSearchIndex>` rather than
 * `import type { MiniSearch } from 'minisearch'`, so that this file never names the `minisearch`
 * module and the type follows the core's own export.
 *
 * `searchVaultIndex` is the same ranking as a plain function, for a caller with no React state to hang a
 * hook on (a command-palette `PaletteSource.search` is one). `toVaultPaletteResults` projects hits into
 * the `{ id, title, detail, to }` rows basalt-ui's `CommandPalette` draws for a record source.
 *
 * Snippet building (`buildSnippet`) lives in `basalt-ui-obsidian/core/search`, not here — it used to be
 * a second, weaker duplicate of the core's markdown-to-text flattening, which is exactly why
 * snippets leaked raw callout/table syntax the index itself had already learned to strip. One
 * implementation now backs both.
 */
import { useEffect, useMemo, useState } from 'react'
import { buildSearchIndex, stripMarkdownToText } from '../core/search/index.js'
import { snippetOfText } from '../core/search/snippet.js'
import type { VaultIndex, VaultNote } from '../core/index.js'
import { useVault } from '../context.js'

type VaultMiniSearch = ReturnType<typeof buildSearchIndex>

/** Results below this fraction of the top hit's score are dropped before `limit` is applied — a
 * fixed threshold doesn't generalize across queries with very different absolute score ranges, but
 * "how close to the best match" does. Measured against the real 105-note vault: a broad single-word
 * term like "health" or "note" carries a long, fast-decaying tail of barely-relevant hits (46 and 43
 * total) that this trims to a handful, while a specific multi-word query like "wild rift" keeps its
 * whole, evenly-scored topic cluster. */
const RELEVANCE_CUTOFF_FRACTION = 0.25

/** The vault-relative folder a hit's note lives in, e.g. `wiki/health/peptides` for
 * `wiki/health/peptides/index.md` — the muted secondary line under a result title, since two notes
 * sharing a title (a curated `Health` page and its `wiki/` counterpart) are otherwise
 * indistinguishable in a flat results list. A root-level note has no folder. */
export function folderPath(path: string): string {
  const slashIndex = path.lastIndexOf('/')
  return slashIndex === -1 ? '' : path.slice(0, slashIndex)
}

export type UseVaultSearchOptions = {
  /** Supply a prebuilt/loaded index (e.g. via `loadSearchIndex` over a served `VaultBundle`) to
   * skip building one locally. Omit to build one from `useVault().index` on first use. */
  readonly searchIndex?: VaultMiniSearch
  /** Debounce, in ms, between typing and running `search()`. Default 150. */
  readonly debounceMs?: number
  /** Max hits returned. Default 20. */
  readonly limit?: number
}

export type VaultSearchHit = {
  readonly path: string
  readonly slug: string
  readonly title: string
  readonly score: number
  readonly snippet?: string
  /** The indexed words the query matched exactly or through a typo, for `highlightSegments`. */
  readonly terms?: readonly string[]
}

export type UseVaultSearchResult = {
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly hits: readonly VaultSearchHit[]
  readonly isReady: boolean
}

/** Each note's body as plain text, so a key press does not strip every hit again. */
const strippedBodies = new WeakMap<VaultNote, string>()

function strippedBody(note: VaultNote): string {
  let text = strippedBodies.get(note)
  if (text === undefined) {
    text = stripMarkdownToText(note.body)
    strippedBodies.set(note, text)
  }
  return text
}

/** Ranked hits for `query` — the one implementation behind `useVaultSearch` and any caller that
 * searches outside React state. An empty (or whitespace) query has no hits. */
export function searchVaultIndex(
  miniSearch: VaultMiniSearch,
  index: VaultIndex,
  query: string,
  limit = 20,
): readonly VaultSearchHit[] {
  const trimmed = query.trim()
  if (trimmed === '') return []

  const results = miniSearch.search(trimmed)
  const topScore = results[0]?.score ?? 0
  const relevant =
    topScore > 0
      ? results.filter((result) => result.score >= topScore * RELEVANCE_CUTOFF_FRACTION)
      : results

  // A search without prefixes names the words matched whole (exactly or through a typo); a word
  // only a prefix reached is marked as far as it was typed.
  const whole = new Map(
    miniSearch
      .search(trimmed, { prefix: false, combineWith: 'OR' })
      .map((result) => [String(result.id), result.terms]),
  )

  return relevant.slice(0, limit).map((result): VaultSearchHit => {
    const path = String(result['path'])
    const slug = String(result['slug'])
    const title = String(result['title'])
    const note = index.byPath.get(path)
    const snippet =
      note === undefined ? undefined : snippetOfText(strippedBody(note), title, trimmed)

    return {
      path,
      slug,
      title,
      score: result.score,
      terms: whole.get(String(result.id)) ?? [],
      ...(snippet !== undefined && { snippet }),
    }
  })
}

export function useVaultSearch(options: UseVaultSearchOptions = {}): UseVaultSearchResult {
  const { index } = useVault()
  const { searchIndex, debounceMs = 150, limit = 20 } = options
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  // Lazy + once: only (re)built when `index` or a caller-supplied `searchIndex` changes identity —
  // never as a side effect of `query` changing, which is what keeps typing cheap.
  const miniSearch = useMemo(() => searchIndex ?? buildSearchIndex(index), [searchIndex, index])

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(query), debounceMs)
    return () => clearTimeout(handle)
  }, [query, debounceMs])

  const hits = useMemo<readonly VaultSearchHit[]>(
    () => searchVaultIndex(miniSearch, index, debouncedQuery, limit),
    [miniSearch, debouncedQuery, limit, index],
  )

  return { query, setQuery, hits, isReady: true }
}

/** One row for basalt-ui's `CommandPalette` record source (`PaletteResult` without the optional parts). */
export type VaultPaletteResult<To = string> = {
  readonly id: string
  readonly title: string
  /** The hit's snippet, else its folder. */
  readonly detail?: string
  /** Where choosing the row goes — whatever the consumer's `href` returns (basalt-ui's palette takes a `navTarget(...)`). */
  readonly to: To
}

export type ToVaultPaletteResultsOptions<To = string> = {
  /** Consumer owns routing — maps a hit to its destination. */
  readonly href: (hit: VaultSearchHit) => To
}

/** Project search hits into command-palette rows, for the consumer's own `PaletteSource`. */
export function toVaultPaletteResults<To = string>(
  hits: readonly VaultSearchHit[],
  { href }: ToVaultPaletteResultsOptions<To>,
): VaultPaletteResult<To>[] {
  return hits.map((hit) => {
    const folder = folderPath(hit.path)
    const detail = hit.snippet ?? (folder === '' ? undefined : folder)
    return {
      id: hit.path,
      title: hit.title,
      to: href(hit),
      ...(detail !== undefined && { detail }),
    }
  })
}
