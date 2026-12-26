/**
 * The demo's two users of the shipped search index: neither builds one of its own while the fetch
 * is still running.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { VaultProvider } from 'basalt-ui-obsidian'
import { vaultIndex } from '../../../packages/basalt-ui-obsidian/tests/support/vault.js'
import { ShippedSearchPanel } from '../src/components/shipped-search-panel.js'
import { vaultNotesSource } from '../src/lib/vault-palette.js'

/** A one-note index whose `notes` counts its reads: building a search index reads them once. */
function countingIndex() {
  const index = vaultIndex()
  let reads = 0
  Object.defineProperty(index, 'notes', {
    get: () => {
      reads += 1
      return []
    },
  })
  return { index, reads: () => reads }
}

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('shipped search index', () => {
  test('the palette builds its fallback at the first query, once per vault index', async () => {
    const { index, reads } = countingIndex()
    const source = vaultNotesSource(undefined, index)
    const signal = new AbortController().signal
    expect(reads()).toBe(0)

    await source.search?.('alpha', signal)
    await vaultNotesSource(undefined, index).search?.('beta', signal)

    expect(reads()).toBe(1)
  })

  test('the search panel mounts only once the fetch has answered, without the index if it failed', async () => {
    const { index, reads } = countingIndex()
    let fail: () => void = () => {}
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(new Response('', { status: 500 }))
      })) as unknown as typeof fetch
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={client}>
        <VaultProvider index={index}>
          <ShippedSearchPanel />
        </VaultProvider>
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(reads()).toBe(0)

    fail()

    expect(await screen.findByRole('searchbox')).toBeDefined()
    expect(reads()).toBe(1)
  })
})
