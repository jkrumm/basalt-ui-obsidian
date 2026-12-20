/**
 * `VAULT_NAV` — the ONE typed navigation definition (basalt-ui `defineNav`).
 *
 * It drives every surface `AppShell` renders: the desktop rail, the phone's bottom bar, the
 * breadcrumb and the command palette's destinations. On desktop `routes/__root.tsx` hides the five
 * browse items from the rail and the palette; they still name their pages' crumbs. `AppShell nav={VAULT_NAV}` (`routes/__root.tsx`)
 * resolves active state through the router.
 *
 * Every destination is marked `mobile: 'slot'`, which makes the five of them the phone bar's slots
 * (the bar holds at most four plus More, so the fifth sits behind More).
 *
 * `link: linkOptions({...})` rather than a flat `to` is load-bearing, not cosmetic: TanStack's
 * validator is an assignability check and does no excess-property checking, so a flat shape would
 * let a metadata typo compile silently. The `Register` augmentation that makes `to` a checked
 * literal lives in `../main.tsx`; without it every `to` widens to `string` and this file validates
 * nothing while reporting zero errors.
 *
 * `BROWSE_SURFACES` (`./browse-surfaces.ts`) stays separate on purpose — it is the desktop sidebar
 * strip's LOCAL-STATE switch (see `components/sidebar-panels.tsx`), not a set of routes.
 */
import { linkOptions } from '@tanstack/react-router'
import { defineNav } from 'basalt-ui/router'
import { Bookmark, Clock, ListTree, Search, Tags, Waypoints } from 'lucide-react'

export const VAULT_NAV = defineNav({
  sections: [
    {
      id: 'vault',
      label: 'Vault',
      items: [
        {
          id: 'tree',
          label: 'Tree',
          icon: ListTree,
          mobile: 'slot',
          link: linkOptions({ to: '/' }),
        },
        {
          id: 'search',
          label: 'Search',
          icon: Search,
          mobile: 'slot',
          // Exact, like every entry here: the five browse routes are siblings of the `$` splat note
          // route, and a prefix match would keep a tab lit while a note page is open.
          exact: true,
          link: linkOptions({ to: '/search' }),
        },
        {
          id: 'tags',
          label: 'Tags',
          icon: Tags,
          mobile: 'slot',
          exact: true,
          link: linkOptions({ to: '/tags' }),
        },
        {
          id: 'bookmarks',
          label: 'Bookmarks',
          short: 'Marks',
          icon: Bookmark,
          mobile: 'slot',
          exact: true,
          link: linkOptions({ to: '/bookmarks' }),
        },
        {
          id: 'recent',
          label: 'Recent',
          icon: Clock,
          mobile: 'slot',
          exact: true,
          link: linkOptions({ to: '/recent' }),
        },
        {
          id: 'graph',
          label: 'Graph',
          icon: Waypoints,
          mobile: 'slot',
          exact: true,
          link: linkOptions({ to: '/graph' }),
        },
      ],
    },
  ],
})
