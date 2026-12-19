import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { addBookmark, readBookmarks, removeBookmark } from '../../src/core/bookmarks.js'

describe('readBookmarks', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ovc-bookmarks-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  async function writeBookmarksJson(content: string): Promise<void> {
    await mkdir(join(root, '.obsidian'), { recursive: true })
    await writeFile(join(root, '.obsidian', 'bookmarks.json'), content, 'utf8')
  }

  test('a missing bookmarks.json is not an error — it degrades to an empty array', async () => {
    expect(await readBookmarks(root)).toEqual([])
  })

  test('malformed JSON is not an error — it degrades to an empty array', async () => {
    await writeBookmarksJson('{not json')
    expect(await readBookmarks(root)).toEqual([])
  })

  test('a top-level shape with no items array degrades to an empty array', async () => {
    await writeBookmarksJson(JSON.stringify({ notItems: [] }))
    expect(await readBookmarks(root)).toEqual([])
  })

  test('parses file, folder, and search entries, carrying title and ctime through', async () => {
    await writeBookmarksJson(
      JSON.stringify({
        items: [
          { type: 'file', ctime: 1776076040348, path: 'Areas/Health/Ernährungsplan.md' },
          { type: 'file', path: 'a.md', subpath: 'heading', title: 'Renamed' },
          { type: 'folder', path: 'Areas' },
          { type: 'search', query: 'tag:#health' },
        ],
      }),
    )

    const bookmarks = await readBookmarks(root)

    expect(bookmarks).toEqual([
      { type: 'file', ctime: 1776076040348, path: 'Areas/Health/Ernährungsplan.md' },
      { type: 'file', path: 'a.md', subpath: 'heading', title: 'Renamed' },
      { type: 'folder', path: 'Areas' },
      { type: 'search', query: 'tag:#health' },
    ])
  })

  test('parses a nested group, recursing into its items', async () => {
    await writeBookmarksJson(
      JSON.stringify({
        items: [
          {
            type: 'group',
            title: 'Reading',
            items: [
              { type: 'file', path: 'a.md' },
              { type: 'group', items: [{ type: 'file', path: 'b.md' }] },
            ],
          },
        ],
      }),
    )

    const bookmarks = await readBookmarks(root)

    expect(bookmarks).toEqual([
      {
        type: 'group',
        title: 'Reading',
        items: [
          { type: 'file', path: 'a.md' },
          { type: 'group', items: [{ type: 'file', path: 'b.md' }] },
        ],
      },
    ])
  })

  test('a group with no items becomes a group with an empty items array, not a drop', async () => {
    await writeBookmarksJson(JSON.stringify({ items: [{ type: 'group', title: 'Empty' }] }))
    expect(await readBookmarks(root)).toEqual([{ type: 'group', title: 'Empty', items: [] }])
  })

  test('an unknown type is dropped', async () => {
    await writeBookmarksJson(
      JSON.stringify({ items: [{ type: 'graph' }, { type: 'file', path: 'kept.md' }] }),
    )
    expect(await readBookmarks(root)).toEqual([{ type: 'file', path: 'kept.md' }])
  })

  test('a file entry missing path is dropped', async () => {
    await writeBookmarksJson(
      JSON.stringify({ items: [{ type: 'file' }, { type: 'file', path: 'kept.md' }] }),
    )
    expect(await readBookmarks(root)).toEqual([{ type: 'file', path: 'kept.md' }])
  })

  test('a folder entry missing path is dropped', async () => {
    await writeBookmarksJson(JSON.stringify({ items: [{ type: 'folder' }] }))
    expect(await readBookmarks(root)).toEqual([])
  })

  test('a search entry missing query is dropped', async () => {
    await writeBookmarksJson(JSON.stringify({ items: [{ type: 'search' }] }))
    expect(await readBookmarks(root)).toEqual([])
  })
})

describe('addBookmark and removeBookmark', () => {
  let root: string
  const file = () => join(root, '.obsidian', 'bookmarks.json')

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ovc-bookmarks-write-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  async function seed(content: string): Promise<void> {
    await mkdir(join(root, '.obsidian'), { recursive: true })
    await writeFile(file(), content, 'utf8')
  }

  test('addBookmark appends to an existing file and keeps unknown keys and entries', async () => {
    await seed(
      JSON.stringify({
        items: [
          { type: 'graph', options: { depth: 2 } },
          { type: 'file', path: 'a.md' },
        ],
        sidebar: { open: true },
      }),
    )

    expect(await addBookmark(root, { type: 'file', path: 'b.md', ctime: 7 })).toBe(true)

    const written = JSON.parse(await readFile(file(), 'utf8'))
    expect(written).toEqual({
      items: [
        { type: 'graph', options: { depth: 2 } },
        { type: 'file', path: 'a.md' },
        { type: 'file', path: 'b.md', ctime: 7 },
      ],
      sidebar: { open: true },
    })
  })

  test('a new file bookmark carries a ctime, and adding one twice writes it once', async () => {
    const before = Date.now()
    await addBookmark(root, { type: 'file', path: 'a.md' })
    expect(await addBookmark(root, { type: 'file', path: 'a.md' })).toBe(false)

    const items = JSON.parse(await readFile(file(), 'utf8')).items
    expect(items).toHaveLength(1)
    expect(items[0].ctime).toBeGreaterThanOrEqual(before)
  })

  test('overlapping writes on one vault all land', async () => {
    const paths = Array.from({ length: 12 }, (_, i) => `n${i}.md`)
    await Promise.all(paths.map((path) => addBookmark(root, { type: 'file', path, ctime: 1 })))
    await Promise.all(paths.slice(0, 4).map((path) => removeBookmark(root, { path })))

    const items = JSON.parse(await readFile(file(), 'utf8')).items
    expect(items.map((i: { path: string }) => i.path).toSorted()).toEqual(paths.slice(4).toSorted())
    expect(await readdir(join(root, '.obsidian'))).toEqual(['bookmarks.json'])
  })

  test('removeBookmark finds a bookmark inside a group', async () => {
    await seed(
      JSON.stringify({
        items: [
          {
            type: 'group',
            title: 'Reading',
            extra: 1,
            items: [
              { type: 'file', path: 'a.md' },
              {
                type: 'group',
                items: [
                  { type: 'file', path: 'b.md' },
                  { type: 'search', query: 'q' },
                ],
              },
            ],
          },
          { type: 'file', path: 'c.md' },
        ],
      }),
    )

    expect(await removeBookmark(root, { path: 'b.md' })).toBe(true)
    expect(await removeBookmark(root, { query: 'q' })).toBe(true)
    expect(await removeBookmark(root, { path: 'nope.md' })).toBe(false)

    expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({
      items: [
        {
          type: 'group',
          title: 'Reading',
          extra: 1,
          items: [
            { type: 'file', path: 'a.md' },
            { type: 'group', items: [] },
          ],
        },
        { type: 'file', path: 'c.md' },
      ],
    })
  })

  test('the file keeps its tab indent', async () => {
    await seed('{\n\t"items": [\n\t\t{\n\t\t\t"type": "file",\n\t\t\t"path": "a.md"\n\t\t}\n\t]\n}')
    await addBookmark(root, { type: 'file', path: 'b.md', ctime: 1 })
    const raw = await readFile(file(), 'utf8')
    expect(raw).toContain('\n\t"items": [\n\t\t{')
    expect(raw).not.toContain('  ')
    expect(raw.endsWith('\n')).toBe(false)
  })

  test('the file keeps its space indent and trailing newline', async () => {
    await seed('{\n  "items": []\n}\n')
    await addBookmark(root, { type: 'file', path: 'a.md', ctime: 1 })
    const raw = await readFile(file(), 'utf8')
    expect(raw).toContain('\n  "items": [\n    {')
    expect(raw.endsWith('}\n')).toBe(true)
  })

  test('a missing file is created as {"items":[…]}', async () => {
    await addBookmark(root, { type: 'folder', path: 'Areas', ctime: 1 })
    const raw = await readFile(file(), 'utf8')
    expect(JSON.parse(raw)).toEqual({ items: [{ type: 'folder', path: 'Areas', ctime: 1 }] })
    expect(raw).toContain('\t"items"')
    expect(await readBookmarks(root)).toEqual([{ type: 'folder', path: 'Areas', ctime: 1 }])
  })

  test('removeBookmark on a missing file writes nothing', async () => {
    expect(await removeBookmark(root, { path: 'a.md' })).toBe(false)
    expect(await readdir(root)).toEqual([])
  })

  test('a write leaves no temp file behind', async () => {
    await addBookmark(root, { type: 'file', path: 'a.md' })
    await addBookmark(root, { type: 'file', path: 'b.md' })
    await removeBookmark(root, { path: 'a.md' })
    expect(await readdir(join(root, '.obsidian'))).toEqual(['bookmarks.json'])
  })

  test('a file that is not a JSON object is left alone and the write throws', async () => {
    await seed('{not json')
    await expect(addBookmark(root, { type: 'file', path: 'a.md' })).rejects.toThrow()
    expect(await readFile(file(), 'utf8')).toBe('{not json')
    expect(await readdir(join(root, '.obsidian'))).toEqual(['bookmarks.json'])
  })
})
