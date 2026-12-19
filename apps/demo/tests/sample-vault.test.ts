/**
 * The authored `sample-vault/` the demo builds from when no `VAULT_DIR` is set. The vault is data,
 * so these tests hold its shape: enough notes and folders to show the reader, links that all resolve,
 * every note tagged, and a bookmark group for the Bookmarks panel.
 *
 * Imports the core from source, not `basalt-ui-obsidian/core`, whose exports point at the gitignored
 * `dist/`: this file then runs on a fresh checkout before any build.
 */
import { describe, expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { readVault } from '../../../packages/basalt-ui-obsidian/src/core/vault-reader.js'

const SAMPLE_VAULT = fileURLToPath(new URL('../../../sample-vault', import.meta.url))
const index = await readVault(SAMPLE_VAULT)

describe('sample-vault', () => {
  test('holds 40 notes in at least five top folders', () => {
    expect(index.notes).toHaveLength(40)
    const folders = new Set(index.notes.map((note) => note.path.split('/')[0]))
    expect(folders.size).toBeGreaterThanOrEqual(5)
  })

  test('has no link without a resolved path', () => {
    const dead = index.notes.flatMap((note) =>
      note.links
        .filter((link) => link.resolvedPath === undefined)
        .map((link) => `${note.path}: ${link.raw}`),
    )
    expect(dead).toEqual([])
  })

  test('tags every note and links every note at least twice', () => {
    for (const note of index.notes) {
      expect(note.tags.length, `${note.path} tags`).toBeGreaterThanOrEqual(1)
      expect(note.links.length, `${note.path} links`).toBeGreaterThanOrEqual(2)
    }
  })

  test('has bookmarks', () => {
    expect(index.bookmarks.length).toBeGreaterThan(0)
  })
})
