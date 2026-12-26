/**
 * `VaultSearchPanel` over the build-time MiniSearch index, mounted once that index is there:
 * mounted earlier, the panel would build a full index on the main thread and throw it away. When the
 * fetch fails (or waits for a network) the panel mounts without and builds its own.
 */
import { Spinner } from 'basalt-ui/ui/skeleton'
import { VaultSearchPanel } from 'basalt-ui-obsidian'
import type { VaultSearchPanelProps } from 'basalt-ui-obsidian'
import { useSearchIndexQuery } from '../lib/vault-data'

export function ShippedSearchPanel(props: Omit<VaultSearchPanelProps, 'searchIndex'>) {
  const { data: searchIndex, isLoading } = useSearchIndexQuery()
  if (isLoading) return <Spinner />
  return <VaultSearchPanel {...props} {...(searchIndex !== undefined && { searchIndex })} />
}
