/**
 * Hooks over the vault query definitions in `../queries/vault.ts` — the vault index and the
 * prebuilt MiniSearch index, both loaded once and never refetched.
 */
import { useQuery } from '@tanstack/react-query'
import { searchIndexQuery, vaultIndexQuery } from '../queries/vault'

export function useSearchIndexQuery() {
  return useQuery(searchIndexQuery())
}

export function useVaultIndexQuery() {
  return useQuery(vaultIndexQuery())
}
