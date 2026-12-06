/**
 * Bookmarks browse route — `VaultBookmarksPanel` as the page. The shell's crumb and the nav label name the page,
 * so no heading of its own sits above the panel. See `routes/index.tsx`'s module doc for the
 * phone-tab / desktop-panel duality this and every other browse route share.
 *
 * These five static paths sit alongside the `$.tsx` splat note route. TanStack ranks static
 * segments above a splat, so `/tags` etc. always win the match — but a top-level vault note whose
 * slug is literally `tags`/`search`/`recent`/`bookmarks` would become permanently unreachable at its
 * own URL. This is a known, accepted constraint rather than something worth a runtime guard: the
 * vault's own contract forbids root-level notes, so a top-level note of any name cannot exist in the
 * first place.

 *
 * `onOpenSearch` is wired here too (not just in the desktop sidebar, `../components/sidebar-panels.tsx`)
 * so a saved Obsidian *search* bookmark works the same way when browsing bookmarks as a full phone
 * page — it navigates to `/search?q=…`, the same destination the sidebar's own wiring uses.
 */
import { createFileRoute } from '@tanstack/react-router'
import { Page } from 'basalt-ui/page'
import { VaultBookmarksPanel } from 'basalt-ui-obsidian'
import { useNavigateToSearch } from '../lib/navigate-to-search'

function BookmarksPage() {
  const onOpenSearch = useNavigateToSearch()

  return (
    <Page>
      <VaultBookmarksPanel onOpenSearch={onOpenSearch} />
    </Page>
  )
}

export const Route = createFileRoute('/bookmarks')({ component: BookmarksPage })
