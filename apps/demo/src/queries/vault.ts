/**
 * The build-time artifacts `vite-plugins/vault-data.ts` emits, as query definitions: the
 * `VaultBundle` (`vault.json`) rehydrated into a `VaultIndex` — the one thing `VaultProvider` needs —
 * the MiniSearch index (`search-index.json`) and, when the build baked it, `history.json`. Fetched (not imported), so the service worker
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

/** `history.json`, as `vite-plugins/vault-data.ts` writes it: newest first per note path. */
export type BakedHistory = Readonly<
  Record<
    string,
    readonly {
      readonly id: string
      readonly at: number
      readonly subject?: string
      readonly text: string
    }[]
  >
>

/**
 * `null` when the build wrote no history. A missing file answers 404, or the SPA's `index.html` with
 * a 200, so only a JSON body counts as one.
 */
async function fetchHistory(): Promise<BakedHistory | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}history.json`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Failed to load history.json (${String(res.status)})`)
  if (res.headers.get('content-type')?.includes('json') !== true) return null
  return (await res.json()) as BakedHistory
}

export const historyQuery = () =>
  queryOptions({
    queryKey: ['vault-history'],
    queryFn: fetchHistory,
    staleTime: Number.POSITIVE_INFINITY,
  })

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
