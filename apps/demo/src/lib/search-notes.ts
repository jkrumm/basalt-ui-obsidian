/**
 * The command palette's note search. The shipped index when it is there; else one built from the
 * vault at the first query that needs it, and kept for that vault index.
 */
import { searchVaultIndex } from 'basalt-ui-obsidian'
import type { VaultSearchHit } from 'basalt-ui-obsidian'
import type { VaultIndex } from 'basalt-ui-obsidian/core'
import { buildSearchIndex } from 'basalt-ui-obsidian/core/search'

type SearchIndex = ReturnType<typeof buildSearchIndex>

const fallbackIndexes = new WeakMap<VaultIndex, SearchIndex>()

function fallbackIndex(index: VaultIndex): SearchIndex {
  let built = fallbackIndexes.get(index)
  if (built === undefined) {
    built = buildSearchIndex(index)
    fallbackIndexes.set(index, built)
  }
  return built
}

export function searchNotes(
  searchIndex: SearchIndex | undefined,
  index: VaultIndex,
  query: string,
  limit: number,
): readonly VaultSearchHit[] {
  if (query.trim() === '') return []
  return searchVaultIndex(searchIndex ?? fallbackIndex(index), index, query, limit)
}
