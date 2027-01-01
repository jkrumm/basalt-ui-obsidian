/**
 * Root route — loads the build-time vault bundle via react-query, then wraps the page tree in
 * `<VaultProvider>` (the one seam every basalt-ui-obsidian component reads from) and `<AppShell>`
 * (app chrome).
 *
 * Navigation is ONE typed definition — `VAULT_NAV` (`../lib/nav.tsx`) — passed to the shell as
 * `nav={VAULT_NAV}`, which renders it as the desktop rail, the phone's bottom bar and the
 * breadcrumb.
 *
 * The five browse destinations appear once per screen, as in Obsidian: on desktop the rail's custom
 * block (`../components/sidebar-panels.tsx`) switches a panel beside the note you are reading, so the
 * shell leaves their nav rows out (`hidden`); on a phone, which has no rail, the bar navigates to
 * their full pages. The routes exist at every size, for a shared URL.
 */
import { useMemo, useState } from 'react'
import { createRootRoute, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { EmptyState, useSizeClass } from 'basalt-ui/page'
import { AppShell } from 'basalt-ui/shell'
import { Spinner } from 'basalt-ui/ui/skeleton'
import { PanelLeft } from 'lucide-react'
import {
  VaultProvider,
  encodeSlugPath,
  headingFragment,
  localBookmarkStore,
} from 'basalt-ui-obsidian'
import type {
  VaultFileHrefResolver,
  VaultHrefResolver,
  VaultLinkRenderer,
} from 'basalt-ui-obsidian'
import { SidebarPanels } from '../components/sidebar-panels'
import { TabStrip } from '../components/tab-strip'
import { BROWSE_SURFACES } from '../lib/browse-surfaces'
import { VAULT_NAV } from '../lib/nav'
import { useVaultIndexQuery } from '../lib/vault-data'
import { renderVaultIcon } from '../lib/vault-icons'
import { VaultPalette } from '../lib/vault-palette'
import { decodeSlugPath } from '../lib/slug-path'

// Mirrors VaultProvider's own default (context.tsx) explicitly, so the URL shape stays a documented
// contract of this app's routing rather than an implicit package default.
const hrefFor: VaultHrefResolver = (note, anchor) => {
  // Per-segment encoding, not the raw slug: `#`, `?` and `%` are legal in Obsidian filenames and
  // structural in a URL — see `encodeSlugPath`'s doc. `routes/$.tsx` reads the splat param, which
  // TanStack Router hands back already decoded, so the round trip closes.
  const base = `/${encodeSlugPath(note.slug)}`
  if (anchor === undefined || anchor === '') return base
  return `${base}#${headingFragment(note.headings, anchor)}`
}

/** A `.base` file has a page of its own (`routes/$.tsx`); `#View` picks the view it starts on. */
const hrefForFile: VaultFileHrefResolver = (path, anchor) => {
  if (!path.endsWith('.base')) return undefined
  const base = `/${encodeSlugPath(path)}`
  return anchor === undefined || anchor === '' ? base : `${base}#${encodeURIComponent(anchor)}`
}

const renderLink: VaultLinkRenderer = (href, children) => <Link to={href as never}>{children}</Link>

/** The nav rows the sidebar's panel strip already stands for. */
const PANEL_NAV_IDS = BROWSE_SURFACES.map((surface) => surface.key)

function RootLayout() {
  const { data: index, isLoading, isError, error } = useVaultIndexQuery()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [paletteOpen, setPaletteOpen] = useState(false)
  const compact = useSizeClass() === 'compact'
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
      hrefForFile={hrefForFile}
      renderLink={renderLink}
      renderIcon={renderVaultIcon}
      preview
      {...(bookmarks !== undefined && { bookmarks })}
    >
      <AppShell
        brand={{ name: 'Vault' }}
        nav={VAULT_NAV}
        // The search row is at every width. Desktop's sidebar has an inline Search tab; the row
        // opens the palette, as Mod+K does.
        search={{ onOpen: () => setPaletteOpen(true) }}
        // A note page sets its own `document.title` (`routes/$.tsx`); the shell leaves it alone.
        documentTitle={false}
        hidden={compact ? [] : PANEL_NAV_IDS}
        blocks={[
          {
            kind: 'custom',
            id: 'vault-panels',
            // The collapsed rail keeps the panels, behind one icon.
            collapsed: { label: 'Browse vault', icon: PanelLeft },
            render: () => <SidebarPanels activePath={activePath} />,
          },
        ]}
      >
        <TabStrip activePath={activePath} />
        <Outlet />
        <VaultPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </AppShell>
    </VaultProvider>
  )
}

export const Route = createRootRoute({ component: RootLayout })
