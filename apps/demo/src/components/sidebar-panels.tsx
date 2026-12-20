/**
 * `SidebarPanels` — the `kind: 'custom'` block in `AppShell`'s `blocks`, desktop-only: a sticky strip
 * of five icon tabs (Tree/Search/Tags/Bookmarks/Recent) above whichever of the five panels is
 * currently selected.
 *
 * Selection is local state persisted to this device (`persisted`, key `brain:sidebar-panel`) —
 * deliberately NOT URL-driven. The desktop sidebar sits BESIDE a note: switching to Tags while reading
 * a note must not navigate away from it, and a single pathname can't encode "show note X" and "show
 * panel Y" at once. The five NAV destinations (`../lib/nav.tsx`, drawn by the shell as the phone's
 * bottom bar, and left out of the desktop rail for this strip) are URL-driven for exactly the opposite
 * reason — there the panel IS the whole page, so the URL is the natural, shareable,
 * back-button-friendly source of truth for it.
 *
 * `TABS` reads from `../lib/browse-surfaces.ts` — the single source of truth for the five browse
 * surfaces' labels/icons/order for THIS strip; `../lib/nav.tsx` is the routed counterpart.
 */
import { persisted, useControl } from 'basalt-ui'
import { Pressable } from 'basalt-ui/ui/button'
import { Tooltip } from 'basalt-ui/ui/tooltip'
import {
  VaultBookmarksPanel,
  VaultRecentPanel,
  VaultSearchPanel,
  VaultTagsPanel,
  VaultTreePanel,
} from 'basalt-ui-obsidian'
import { BROWSE_SURFACES } from '../lib/browse-surfaces'
import type { BrowseSurfaceKey } from '../lib/browse-surfaces'
import { useNavigateToSearch } from '../lib/navigate-to-search'
import { useSearchIndexQuery } from '../lib/vault-data'
import classes from './sidebar-panels.module.css'

type PanelKey = BrowseSurfaceKey

const DEFAULT_PANEL: PanelKey = 'tree'

const TABS = BROWSE_SURFACES

/** Exported for `sidebar-panels.test.ts` — no consumer outside this module needs the guard. */
export function isPanelKey(value: unknown): value is PanelKey {
  return (
    value === 'tree' ||
    value === 'search' ||
    value === 'tags' ||
    value === 'bookmarks' ||
    value === 'recent'
  )
}

/** `persisted` guards its storage access (a blocked or throwing one keeps the choice in memory
 * for the session); a stored value that is no panel key reads as the default. */
const sidebarPanel = persisted<PanelKey>('brain:sidebar-panel', {
  version: 1,
  initial: DEFAULT_PANEL,
})

export type SidebarPanelsProps = {
  readonly activePath: string | undefined
}

export function SidebarPanels({ activePath }: SidebarPanelsProps) {
  const [stored, setPanel] = useControl(sidebarPanel)
  const panel = isPanelKey(stored) ? stored : DEFAULT_PANEL
  // The build-time MiniSearch index, same reasoning as `../routes/search.tsx` — passed only once
  // loaded, since `VaultSearchPanel` builds its own fallback from the vault index in the meantime.
  const { data: searchIndex } = useSearchIndexQuery()

  // A `search`-type bookmark (`VaultBookmarksPanel`'s `onOpenSearch`) navigates to the full `/search`
  // page rather than switching this strip to its own `search` tab — the query needs a shareable,
  // back-button-friendly URL more than it needs to stay inside the sidebar.
  const onOpenSearch = useNavigateToSearch()

  return (
    <div>
      <div role="group" aria-label="Browse vault" className={classes.strip}>
        {TABS.map(({ key, label, Icon }) => (
          <Tooltip key={key} label={label}>
            <Pressable
              aria-label={label}
              aria-pressed={panel === key}
              onClick={() => setPanel(key)}
            >
              <Icon size={16} aria-hidden="true" />
            </Pressable>
          </Tooltip>
        ))}
      </div>
      {panel === 'tree' && <VaultTreePanel {...(activePath !== undefined && { activePath })} />}
      {panel === 'search' && (
        <VaultSearchPanel
          {...(activePath !== undefined && { activePath })}
          {...(searchIndex !== undefined && { searchIndex })}
        />
      )}
      {panel === 'tags' && <VaultTagsPanel {...(activePath !== undefined && { activePath })} />}
      {panel === 'bookmarks' && (
        <VaultBookmarksPanel
          {...(activePath !== undefined && { activePath })}
          onOpenSearch={onOpenSearch}
        />
      )}
      {panel === 'recent' && <VaultRecentPanel {...(activePath !== undefined && { activePath })} />}
    </div>
  )
}
