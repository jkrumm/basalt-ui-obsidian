/**
 * The two build-time artifacts `vite-plugins/vault-data.ts` emits, as query definitions: the
 * `VaultBundle` (`vault.json`) rehydrated into a `VaultIndex` — the one thing `VaultProvider` needs —
 * and the MiniSearch index (`search-index.json`). Fetched (not imported), so the service worker
 * precaches them independently of the JS bundle.
 */
import { queryOptions } from '@tanstack/react-query'
import type { VaultIndex } from 'basalt-ui-obsidian/core'
import { fromVaultBundle, loadSearchIndex } from 'basalt-ui-obsidian/core/search'
import type { VaultBundle } from 'basalt-ui-obsidian/core/search'

async function fetchVaultIndex(): Promise<VaultIndex> {
  const res = await fetch(`${import.meta.env.BASE_URL}vault.json`)
  if (!res.ok) throw new Error(`Failed to load vault.json (${String(res.status)})`)
  const bundle = (await res.json()) as VaultBundle
  return fromVaultBundle(bundle)
}

/**
 * Loads the MiniSearch index the build already emitted, rather than letting `useVaultSearch`
 * rebuild one in the browser. The build step was serializing and precaching `search-index.json`
 * while nothing fetched it — paying for the download AND then re-tokenizing every note on the
 * phone. `loadSearchIndex` deserializes in one pass.
 */
async function fetchSearchIndex() {
  const res = await fetch(`${import.meta.env.BASE_URL}search-index.json`)
  if (!res.ok) throw new Error(`Failed to load search-index.json (${String(res.status)})`)
  return loadSearchIndex(await res.text())
}

export const searchIndexQuery = () =>
  queryOptions({
    queryKey: ['vault-search-index'],
    queryFn: fetchSearchIndex,
    staleTime: Number.POSITIVE_INFINITY,
  })

export const vaultIndexQuery = () =>
  queryOptions({
    queryKey: ['vault-index'],
    queryFn: fetchVaultIndex,
    staleTime: Number.POSITIVE_INFINITY,
  })
