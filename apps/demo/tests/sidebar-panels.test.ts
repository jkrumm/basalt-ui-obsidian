/**
 * `isPanelKey` — the guard `SidebarPanels` applies to the persisted tab key before trusting it
 * (`../src/components/sidebar-panels.tsx`; the choice persists through basalt-ui's `persisted`, which
 * owns the storage access). A plain function, testable without mounting the component — same
 * "no-mount" convention `vault-icons.test.tsx` already follows in this app (two React copies in this
 * workspace trip "Invalid hook call" the moment anything mounts).
 */
import { describe, expect, test } from 'bun:test'
import { isPanelKey } from '../src/components/sidebar-panels.js'

describe('isPanelKey', () => {
  test('accepts each of the five panel keys', () => {
    for (const key of ['tree', 'search', 'tags', 'bookmarks', 'recent']) {
      expect(isPanelKey(key)).toBe(true)
    }
  })

  test('rejects an unrecognized string and null', () => {
    expect(isPanelKey('nonsense')).toBe(false)
    expect(isPanelKey(null)).toBe(false)
  })
})
