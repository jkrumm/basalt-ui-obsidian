/**
 * Recent browse route — `VaultRecentPanel` as the page. The shell's crumb and the nav label name the page,
 * so no heading of its own sits above the panel. See `routes/index.tsx`'s module doc for the
 * phone-tab / desktop-panel duality this and every other browse route share.
 *
 * These five static paths sit alongside the `$.tsx` splat note route. TanStack ranks static
 * segments above a splat, so `/tags` etc. always win the match — but a top-level vault note whose
 * slug is literally `tags`/`search`/`recent`/`bookmarks` would become permanently unreachable at its
 * own URL. This is a known, accepted constraint rather than something worth a runtime guard: the
 * vault's own contract forbids root-level notes, so a top-level note of any name cannot exist in the
 * first place.
 */
import { createFileRoute } from '@tanstack/react-router'
import { Page } from 'basalt-ui/page'
import { VaultRecentPanel } from 'basalt-ui-obsidian'

function RecentPage() {
  return (
    <Page>
      <VaultRecentPanel />
    </Page>
  )
}

export const Route = createFileRoute('/recent')({ component: RecentPage })
