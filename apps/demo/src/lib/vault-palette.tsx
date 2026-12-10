/**
 * The vault-note source for basalt-ui's command palette (`CommandPalette`, `Mod+K`), wired to
 * `searchVaultIndex`'s MiniSearch-backed relevance ranking and `toVaultPaletteResults`' projection
 * into the palette's record rows. The shell owns one palette, which also lists the nav
 * destinations.
 *
 * The palette debounces the query (150 ms) and aborts a stale call, so the source is a plain async
 * function — no preselection patch and no second filter pass over an already-ranked result set.
 * The prebuilt `search-index.json` is used once it has loaded; until then (or if it never does) an
 * index is built from the vault index.
 */
import { useMemo } from 'react'
import { linkOptions } from '@tanstack/react-router'
import { CommandPalette, defineCommands } from 'basalt-ui/shell'
import { navTarget } from 'basalt-ui/router'
import type { PaletteSource } from 'basalt-ui/shell'
import { searchVaultIndex, toVaultPaletteResults, useVault } from 'basalt-ui-obsidian'
import { buildSearchIndex } from 'basalt-ui-obsidian/core/search'
import { useSearchIndexQuery } from './vault-data'

/** This app registers no commands of its own: the palette lists the nav destinations and the notes. */
const COMMANDS = defineCommands({})

/** Rows shown at most under the "Notes" heading. */
const NOTE_ROWS = 8

export type VaultPaletteProps = {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

export function VaultPalette({ open, onOpenChange }: VaultPaletteProps) {
  const { index } = useVault()
  const { data: searchIndex } = useSearchIndexQuery()

  // Once per index identity, like `useVaultSearch`: the prebuilt index when it has loaded, else one
  // built from the vault.
  const miniSearch = useMemo(() => searchIndex ?? buildSearchIndex(index), [searchIndex, index])
  const source = useMemo<PaletteSource>(
    () => ({
      id: 'vault-notes',
      label: 'Notes',
      limit: NOTE_ROWS,
      search: (query) =>
        Promise.resolve(
          toVaultPaletteResults(searchVaultIndex(miniSearch, index, query, NOTE_ROWS), {
            href: (hit) => navTarget(linkOptions({ to: '/$', params: { _splat: hit.slug } })),
          }),
        ),
    }),
    [miniSearch, index],
  )

  return (
    <CommandPalette
      commands={COMMANDS}
      open={open}
      onOpenChange={onOpenChange}
      placeholder="Search the vault…"
      sources={[source]}
    />
  )
}
