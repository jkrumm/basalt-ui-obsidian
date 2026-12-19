/**
 * Root route — loads the build-time vault bundle via react-query, then wraps the page tree in
 * `<VaultProvider>` (the one seam every basalt-ui-obsidian component reads from) and `<AppShell>`
 * (app chrome).
 *
 * Navigation is ONE typed definition — `VAULT_NAV` (`../lib/nav.tsx`) — passed to the shell as
 * `nav={VAULT_NAV}`, which renders it as the desktop rail, the phone's bottom bar and the
 * breadcrumb.
 *
 * The five browse destinations appear TWICE on desktop by design, and the two are different things:
 * the rail section navigates (each destination is a full page with a shareable URL), while the
 * rail's custom block (`../components/sidebar-panels.tsx`) switches a LOCAL panel beside the note
 * you are reading without leaving it. Before the five routes existed they had no desktop entry
 * point at all.
 */
import { useMemo, useState } from 'react'
import { createRootRoute, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { EmptyState } from 'basalt-ui/page'
import { AppShell } from 'basalt-ui/shell'
import { Spinner } from 'basalt-ui/ui/skeleton'
import { VaultProvider, encodeSlugPath, localBookmarkStore } from 'basalt-ui-obsidian'
import type { VaultHrefResolver, VaultLinkRenderer } from 'basalt-ui-obsidian'
import { SidebarPanels } from '../components/sidebar-panels'
import { VAULT_NAV } from '../lib/nav'
import { useVaultIndexQuery } from '../lib/vault-data'
import { renderVaultIcon } from '../lib/vault-icons'
import { VaultPalette } from '../lib/vault-palette'

// Mirrors VaultProvider's own default (context.tsx) explicitly, so the URL shape stays a documented
// contract of this app's routing rather than an implicit package default.
const hrefFor: VaultHrefResolver = (note, anchor) => {
  // Per-segment encoding, not the raw slug: `#`, `?` and `%` are legal in Obsidian filenames and
  // structural in a URL — see `encodeSlugPath`'s doc. `routes/$.tsx` reads the splat param, which
  // TanStack Router hands back already decoded, so the round trip closes.
  const base = `/${encodeSlugPath(note.slug)}`
  if (anchor === undefined || anchor === '') return base
  const heading = note.headings.find((h) => h.text.toLowerCase() === anchor.toLowerCase())
  return `${base}#${heading?.slug ?? anchor}`
}

/** Inverse of {@link encodeSlugPath} — recovers a vault slug from an encoded pathname. */
function decodeSlugPath(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join('/')
}

const renderLink: VaultLinkRenderer = (href, children) => <Link to={href as never}>{children}</Link>

function RootLayout() {
  const { data: index, isLoading, isError, error } = useVaultIndexQuery()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Favourites are per device here: the vault's own bookmarks are the list until the first change.
  // Built once the index is in (the store's seed is fixed at its first call).
  const bookmarks = useMemo(
    () => (index === undefined ? undefined : localBookmarkStore(index.bookmarks)),
    [index],
  )

  if (isLoading) {
    return (
      <div className="grid h-dvh place-items-center">
        <Spinner />
      </div>
    )
  }

  if (isError || index === undefined) {
    return (
      <div className="grid h-dvh place-items-center">
        <EmptyState
          title="Vault failed to load"
          cause={error instanceof Error ? error.message : 'Unknown error loading vault.json'}
        />
      </div>
    )
  }

  // `pathname` is the raw path, so it carries whatever `hrefFor` encoded — decode it back before
  // looking the note up, or every slug with a space or umlaut misses `bySlug`.
  const activeSlug = pathname === '/' ? undefined : decodeSlugPath(pathname.slice(1))
  const activePath = activeSlug !== undefined ? index.bySlug.get(activeSlug)?.path : undefined

  return (
    <VaultProvider
      index={index}
      hrefFor={hrefFor}
      renderLink={renderLink}
      renderIcon={renderVaultIcon}
      preview
      {...(bookmarks !== undefined && { bookmarks })}
    >
      <AppShell
        brand={{ name: 'Vault' }}
        nav={VAULT_NAV}
        search={{ onOpen: () => setPaletteOpen(true) }}
        // A note page sets its own `document.title` (`routes/$.tsx`); the shell leaves it alone.
        documentTitle={false}
        blocks={[
          {
            kind: 'custom',
            id: 'vault-panels',
            render: () => <SidebarPanels activePath={activePath} />,
          },
        ]}
      >
        <Outlet />
        <VaultPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </AppShell>
    </VaultProvider>
  )
}

export const Route = createRootRoute({ component: RootLayout })
