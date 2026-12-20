/**
 * Search browse route — `VaultSearchPanel` as the page, `autoFocus`ed since a search page's whole
 * reason for existing is to type into it immediately — except on a phone, where the focus would raise
 * the keyboard and take the bottom bar with it. See `routes/index.tsx`'s module doc for the
 * phone-tab / desktop-panel duality this and every other browse route share.
 *
 * The `q` search param seeds `VaultSearchPanel`'s `initialQuery` — this is what makes a saved
 * Obsidian *search* bookmark work: `VaultBookmarksPanel`'s `onOpenSearch(query)` (wired in
 * `../components/sidebar-panels.tsx` and `routes/bookmarks.tsx`) navigates here with `search: { q }`.
 */
import { createFileRoute } from '@tanstack/react-router'
import { Page, useSizeClass } from 'basalt-ui/page'
import { VaultSearchPanel } from 'basalt-ui-obsidian'
import { useSearchIndexQuery } from '../lib/vault-data'

type SearchPageSearch = {
  readonly q?: string
}

function SearchPage() {
  // oxlint-disable-next-line eslint/no-use-before-define -- TanStack's file-route pattern: `Route` is read at render, after the module has evaluated
  const { q } = Route.useSearch()
  // The build-time MiniSearch index — see `../queries/vault.ts` for why this is fetched rather than
  // rebuilt in the browser. Passed only once loaded: `VaultSearchPanel`/`useVaultSearch` build their
  // own fallback index from the vault when `searchIndex` is omitted, so there's nothing to gate
  // rendering on while this query is still in flight.
  const { data: searchIndex } = useSearchIndexQuery()
  const compact = useSizeClass() === 'compact'

  return (
    <Page>
      <VaultSearchPanel
        autoFocus={!compact}
        {...(q !== undefined && { initialQuery: q })}
        {...(searchIndex !== undefined && { searchIndex })}
      />
    </Page>
  )
}

export const Route = createFileRoute('/search')({
  validateSearch: (search: Record<string, unknown>): SearchPageSearch => {
    const q = search['q']
    return typeof q === 'string' ? { q } : {}
  },
  component: SearchPage,
})
