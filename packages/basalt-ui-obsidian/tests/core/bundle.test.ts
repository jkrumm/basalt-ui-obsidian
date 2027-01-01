import { describe, expect, test } from 'bun:test'

import { fromVaultBundle, toVaultBundle } from '../../src/core/search/bundle.js'
import type { VaultBundle } from '../../src/core/search/bundle.js'
import type { VaultIndex, VaultNote } from '../../src/core/types.js'
import { note as baseNote } from '../support/vault.js'

const note = (fields: Partial<VaultNote> = {}): VaultNote =>
  baseNote({ title: 'Note A', body: 'body', ...fields })

describe('toVaultBundle / fromVaultBundle', () => {
  test('round trips through JSON with an equivalent index', () => {
    const a = note({
      path: 'a.md',
      slug: 'a',
      links: [{ raw: '[[b]]', target: 'b', embed: false, resolvedPath: 'b.md' }],
    })
    const b = note({ path: 'b.md', slug: 'b', basename: 'b', title: 'Note B', tags: ['x'] })

    const original: VaultIndex = {
      notes: [a, b],
      byPath: new Map([
        ['a.md', a],
        ['b.md', b],
      ]),
      bySlug: new Map([
        ['a', a],
        ['b', b],
      ]),
      backlinks: new Map([['b.md', [{ from: 'a.md', link: a.links[0]! }]]]),
      tags: new Map([['x', ['b.md']]]),
      bookmarks: [{ type: 'file', path: 'a.md' }],
      tree: {
        name: '',
        path: '',
        kind: 'folder',
        children: [
          { name: 'a', path: 'a.md', kind: 'note', note: a },
          { name: 'b', path: 'b.md', kind: 'note', note: b },
        ],
      },
      attachments: [],
      bases: new Map(),
      resolve: (target, fromPath) => (target === 'b' && fromPath === 'a.md' ? b : undefined),
      resolveFile: () => undefined,
    }

    const json = JSON.stringify(toVaultBundle(original))
    const rehydrated = fromVaultBundle(JSON.parse(json))

    expect(rehydrated.notes).toEqual(original.notes)
    expect([...rehydrated.byPath.entries()]).toEqual([...original.byPath.entries()])
    expect([...rehydrated.backlinks.entries()]).toEqual([...original.backlinks.entries()])
    expect([...rehydrated.tags.entries()]).toEqual([...original.tags.entries()])
    expect(rehydrated.tree).toEqual(original.tree)
    expect(rehydrated.bookmarks).toEqual(original.bookmarks)
  })

  test('a bundle from before version 2 (no bookmarks field) rehydrates with an empty bookmarks array', () => {
    const a = note({ path: 'a.md', slug: 'a' })
    // Simulates a stale `vault.json` precached by the demo app's service worker before this
    // package added `bookmarks` to the bundle shape.
    const staleBundle = {
      version: 1,
      notes: [a],
      backlinks: {},
      tags: {},
      tree: { name: '', path: '', kind: 'folder' as const, children: [] },
    }

    const rehydrated = fromVaultBundle(staleBundle as unknown as VaultBundle)

    expect(rehydrated.bookmarks).toEqual([])
  })

  test('a version 2 bundle (no attachments field) still loads with attachments empty', () => {
    const a = note({ path: 'a.md', slug: 'a' })
    const v2 = {
      version: 2 as const,
      notes: [a],
      backlinks: {},
      tags: {},
      tree: { name: '', path: '', kind: 'folder' as const, children: [] },
      bookmarks: [],
    }

    const rehydrated = fromVaultBundle(v2)

    expect(rehydrated.attachments).toEqual([])
    expect(rehydrated.resolveFile('x.pdf', 'a.md')).toBeUndefined()
    expect(rehydrated.byPath.get('a.md')).toBeDefined()
  })

  test('attachments round trip through a version 3 bundle', () => {
    const a = note({ path: 'a.md', slug: 'a' })
    const index: VaultIndex = {
      notes: [a],
      byPath: new Map([[a.path, a]]),
      bySlug: new Map([[a.slug, a]]),
      backlinks: new Map(),
      tags: new Map(),
      bookmarks: [],
      attachments: ['Drawings/drawing.excalidraw'],
      bases: new Map(),
      tree: { name: '', path: '', kind: 'folder', children: [] },
      resolve: () => undefined,
      resolveFile: () => undefined,
    }

    const bundle = toVaultBundle(index)
    expect(bundle.version).toBe(4)

    const rehydrated = fromVaultBundle(JSON.parse(JSON.stringify(bundle)) as VaultBundle)
    expect(rehydrated.attachments).toEqual(['Drawings/drawing.excalidraw'])
    expect(rehydrated.resolveFile('drawing.excalidraw', 'a.md')).toBe('Drawings/drawing.excalidraw')
  })

  test('a note with a missing mtime (pre-version-2 bundle) is backfilled to 0 on rehydration', () => {
    const a = note({ path: 'a.md', slug: 'a', mtime: undefined as unknown as number })
    const staleBundle = {
      version: 1,
      notes: [a],
      backlinks: {},
      tags: {},
      tree: { name: '', path: '', kind: 'folder' as const, children: [] },
    }

    const rehydrated = fromVaultBundle(staleBundle as unknown as VaultBundle)

    expect(rehydrated.notes[0]?.mtime).toBe(0)
    expect(rehydrated.byPath.get('a.md')?.mtime).toBe(0)
  })

  test('a tree node icon survives the round trip', () => {
    const a = note({ path: 'a.md', slug: 'a' })

    const original: VaultIndex = {
      notes: [a],
      byPath: new Map([['a.md', a]]),
      bySlug: new Map([['a', a]]),
      backlinks: new Map(),
      tags: new Map(),
      bookmarks: [],
      tree: {
        name: '',
        path: '',
        kind: 'folder',
        icon: 'LiBrain',
        children: [{ name: 'a', path: 'a.md', kind: 'note', note: a, icon: 'LiCamera' }],
      },
      attachments: [],
      bases: new Map(),
      resolve: () => undefined,
      resolveFile: () => undefined,
    }

    const rehydrated = fromVaultBundle(JSON.parse(JSON.stringify(toVaultBundle(original))))

    expect(rehydrated.tree.icon).toBe('LiBrain')
    expect(rehydrated.tree.children?.[0]?.icon).toBe('LiCamera')
  })

  test('a tree node with no icon still round trips without gaining one', () => {
    const a = note({ path: 'a.md', slug: 'a' })

    const original: VaultIndex = {
      notes: [a],
      byPath: new Map([['a.md', a]]),
      bySlug: new Map([['a', a]]),
      backlinks: new Map(),
      tags: new Map(),
      bookmarks: [],
      tree: {
        name: '',
        path: '',
        kind: 'folder',
        children: [{ name: 'a', path: 'a.md', kind: 'note', note: a }],
      },
      attachments: [],
      bases: new Map(),
      resolve: () => undefined,
      resolveFile: () => undefined,
    }

    const rehydrated = fromVaultBundle(JSON.parse(JSON.stringify(toVaultBundle(original))))

    expect(rehydrated.tree.icon).toBeUndefined()
    expect(rehydrated.tree.children?.[0]?.icon).toBeUndefined()
  })

  test('the rehydrated resolve() resolves links the same way the original vault would', () => {
    const a = note({ path: 'folder/a.md', slug: 'folder/a' })
    const b = note({ path: 'folder/b.md', slug: 'folder/b', basename: 'b', title: 'B' })

    const original: VaultIndex = {
      notes: [a, b],
      byPath: new Map([
        ['folder/a.md', a],
        ['folder/b.md', b],
      ]),
      bySlug: new Map(),
      backlinks: new Map(),
      tags: new Map(),
      bookmarks: [],
      tree: { name: '', path: '', kind: 'folder', children: [] },
      attachments: [],
      bases: new Map(),
      resolve: () => undefined,
      resolveFile: () => undefined,
    }

    const bundle = JSON.parse(JSON.stringify(toVaultBundle(original)))
    const rehydrated = fromVaultBundle(bundle)

    expect(rehydrated.resolve('b', 'folder/a.md')?.path).toBe('folder/b.md')
    expect(rehydrated.resolve('nonexistent', 'folder/a.md')).toBeUndefined()
  })
})
