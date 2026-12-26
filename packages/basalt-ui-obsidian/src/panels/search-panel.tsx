/**
 * `VaultSearchPanel` — `useVaultSearch` behind an `Input`, rendered as a result list rather than
 * a command-palette overlay. The result row (`SearchResultRow`) is a highlighted title, a
 * 2-line-clamped highlighted snippet and a dimmed folder path, built on the framework-free
 * `highlightSegments`/`folderPath` primitives.
 *
 * The iOS input-hygiene attributes (`autoCapitalize`/`autoCorrect`/`spellCheck`/`enterKeyHint`/
 * `type="search"`) are set on the input — without them iOS capitalizes and autocorrects a vault
 * query out from under the user.
 */
import { Fragment, useEffect } from 'react'
import { Button } from 'basalt-ui/ui/button'
import { Input } from 'basalt-ui/ui/input'
import { highlightSegments } from '../core/search/index.js'
import { useVault } from '../context.js'
import { folderPath, useVaultSearch } from '../nav/use-vault-search.js'
import type { UseVaultSearchOptions, VaultSearchHit } from '../nav/use-vault-search.js'
import classes from './panel.module.css'

export type VaultSearchPanelProps = {
  readonly searchIndex?: UseVaultSearchOptions['searchIndex']
  readonly activePath?: string
  readonly onNavigate?: () => void
  readonly autoFocus?: boolean
  /** Seeds the query once on mount — an initial value, not a controlled prop; `useVaultSearch`
   * still owns `query` as its own state afterward. */
  readonly initialQuery?: string
}

/** Hand-drawn, icon-library-free — same convention as `vault-nav.tsx`'s `DefaultChevronIcon`/
 * `FallbackIcon`. */
function SearchGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  )
}

/** Renders `text` with what the search matched wrapped in `<mark>` — driven by
 * `highlightSegments`. */
function HighlightedText({
  text,
  query,
  terms,
}: {
  readonly text: string
  readonly query: string
  readonly terms: readonly string[] | undefined
}) {
  return (
    <>
      {highlightSegments(text, query, terms).map((segment, i) =>
        segment.matched ? (
          <mark key={i} className={classes.mark}>
            {segment.text}
          </mark>
        ) : (
          <Fragment key={i}>{segment.text}</Fragment>
        ),
      )}
    </>
  )
}

type SearchResultRowProps = {
  readonly hit: VaultSearchHit
  readonly query: string
  readonly active: boolean
  readonly onNavigate: (() => void) | undefined
}

function SearchResultRow({ hit, query, active, onNavigate }: SearchResultRowProps) {
  const { index, hrefFor, renderLink } = useVault()
  const note = index.byPath.get(hit.path)
  if (note === undefined) return null
  const folder = folderPath(hit.path)

  return (
    <div
      role="listitem"
      data-active={active || undefined}
      className={`${classes.row} ${classes.resultRow}`}
      onClick={onNavigate}
    >
      <div className={`${classes.anchorReset} ${classes.resultLink}`}>
        {renderLink(
          hrefFor(note),
          <span className={classes.resultBody}>
            <span className={classes.resultTitle}>
              <HighlightedText text={hit.title} query={query} terms={hit.terms} />
            </span>
            {hit.snippet !== undefined && (
              <span className={classes.resultSnippet}>
                <HighlightedText text={hit.snippet} query={query} terms={hit.terms} />
              </span>
            )}
            {folder !== '' && <span className={classes.folderPath}>{folder}</span>}
          </span>,
        )}
      </div>
    </div>
  )
}

export function VaultSearchPanel({
  searchIndex,
  activePath,
  onNavigate,
  autoFocus,
  initialQuery,
}: VaultSearchPanelProps) {
  const { query, setQuery, hits } = useVaultSearch(searchIndex !== undefined ? { searchIndex } : {})

  // Seeds once, on mount — see `initialQuery`'s own doc for why this deliberately never re-runs.
  // Seeds once on mount and must not re-run when the consumer's prop identity changes — see
  // `initialQuery`'s own doc.
  useEffect(() => {
    if (initialQuery !== undefined && initialQuery !== '') setQuery(initialQuery)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- seeds once on mount by design, see the comment above
  }, [])

  const trimmed = query.trim()

  return (
    <div>
      <div className={classes.toolbar}>
        <div className={classes.searchField}>
          <Input
            size="md"
            autoFocus={autoFocus}
            aria-label="Search the vault"
            placeholder="Search the vault…"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            start={SearchGlyph}
            end={
              trimmed !== '' ? (
                <Button
                  size="sm"
                  shape="icon"
                  variant="ghost"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  ×
                </Button>
              ) : undefined
            }
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            inputMode="search"
            type="search"
          />
        </div>
      </div>
      {trimmed === '' ? (
        <div className={classes.emptyLabel}>Search note titles and body text.</div>
      ) : (
        <>
          <div className={classes.sectionHeader}>
            {hits.length} result{hits.length === 1 ? '' : 's'}
          </div>
          {hits.length === 0 ? (
            <div className={classes.emptyLabel}>{`No notes match "${trimmed}".`}</div>
          ) : (
            <div role="list">
              {hits.map((hit) => (
                <SearchResultRow
                  key={hit.path}
                  hit={hit}
                  query={query}
                  active={hit.path === activePath}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
