/**
 * Reads Obsidian's own `.obsidian/bookmarks.json`, same tolerance idiom as `nav-config.ts`'s
 * `readFolderIcons`: read straight off disk with `readFile` + try/catch, never throw — a missing
 * file, malformed JSON, or a shape this package doesn't recognize all degrade to an empty result
 * rather than failing the vault read.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { matchesBookmark, sameBookmarkTarget } from './bookmark-match.js'
import type { BookmarkMatch } from './bookmark-match.js'
import type { VaultBookmark } from './types.js'

/**
 * Parses one raw `items[]` entry into a {@link VaultBookmark}, or `undefined` when it's a shape
 * this package doesn't recognize — an unknown `type`, a `file`/`folder` with no string `path`, or
 * a `search` with no string `query`. Recognized entries are dropped rather than surfaced with
 * missing required fields, since a downstream consumer can't render a file bookmark with no path.
 * A `group` is the one exception that's never dropped for its own shape: its `items` are parsed
 * recursively (invalid children dropped, same rule), and a missing/malformed `items` array becomes
 * `items: []` rather than being treated as invalid — an empty group is still a real group Obsidian
 * shows in its UI.
 */
function parseBookmark(raw: unknown): VaultBookmark | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const entry = raw as Record<string, unknown>

  const title = typeof entry['title'] === 'string' ? entry['title'] : undefined
  const ctime = typeof entry['ctime'] === 'number' ? entry['ctime'] : undefined
  const common = { ...(title !== undefined && { title }), ...(ctime !== undefined && { ctime }) }

  switch (entry['type']) {
    case 'file': {
      const path = entry['path']
      if (typeof path !== 'string') return undefined
      const subpath = typeof entry['subpath'] === 'string' ? entry['subpath'] : undefined
      return { type: 'file', path, ...(subpath !== undefined && { subpath }), ...common }
    }
    case 'folder': {
      const path = entry['path']
      if (typeof path !== 'string') return undefined
      return { type: 'folder', path, ...common }
    }
    case 'search': {
      const query = entry['query']
      if (typeof query !== 'string') return undefined
      return { type: 'search', query, ...common }
    }
    case 'group': {
      const rawItems = entry['items']
      const items = Array.isArray(rawItems)
        ? rawItems.map(parseBookmark).filter((item): item is VaultBookmark => item !== undefined)
        : []
      return { type: 'group', items, ...common }
    }
    default:
      return undefined
  }
}

/**
 * Reads `<dir>/.obsidian/bookmarks.json` and returns its `items` recursively parsed into
 * {@link VaultBookmark}s. This is unvalidated against the note set on purpose — a bookmark can
 * point at an ignored or deleted note, and deciding how to show that is a UI concern, not this
 * package's. A missing or malformed file is not an error — it degrades to an empty array, same as
 * `readFolderIcons`.
 */
export async function readBookmarks(dir: string): Promise<readonly VaultBookmark[]> {
  try {
    const raw = await readFile(join(dir, '.obsidian', 'bookmarks.json'), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []

    const items = (parsed as Record<string, unknown>)['items']
    if (!Array.isArray(items)) return []

    return items.map(parseBookmark).filter((item): item is VaultBookmark => item !== undefined)
  } catch {
    return []
  }
}

type RawEntry = Record<string, unknown>

function isRawEntry(value: unknown): value is RawEntry {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Drops every match from `items`, groups included, editing the arrays in place. Entries this
 * package does not know are never touched, so a rewrite keeps them. */
function prune(items: unknown[], match: BookmarkMatch): boolean {
  let removed = false
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (!isRawEntry(item)) continue
    if (matchesBookmark(item, match)) {
      items.splice(i, 1)
      removed = true
    } else if (Array.isArray(item['items']) && prune(item['items'], match)) {
      removed = true
    }
  }
  return removed
}

/** The file's own indent: the leading whitespace of its first indented line; a tab when it has none. */
function indentOf(raw: string): string {
  return /^([ \t]+)\S/m.exec(raw)?.[1] ?? '\t'
}

type RawFile = { readonly doc: RawEntry; readonly indent: string; readonly newline: boolean }

/** Reads the raw JSON for a rewrite. A missing file is an empty document; a file that is not a JSON
 * object throws, so a rewrite never replaces something it could not read. */
async function readRaw(dir: string): Promise<RawFile> {
  let raw: string
  try {
    raw = await readFile(join(dir, '.obsidian', 'bookmarks.json'), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { doc: { items: [] }, indent: '\t', newline: false }
    }
    throw error
  }
  const doc: unknown = JSON.parse(raw)
  if (!isRawEntry(doc)) throw new Error('.obsidian/bookmarks.json is not a JSON object')
  if (doc['items'] !== undefined && !Array.isArray(doc['items'])) {
    throw new Error('.obsidian/bookmarks.json has an items value that is not an array')
  }
  return { doc, indent: indentOf(raw), newline: raw.endsWith('\n') }
}

/** Writes through a temp file in the same directory and renames it over the target, so a reader
 * sees the old file or the new one and a failed write leaves no partial file. */
async function writeRaw(dir: string, { doc, indent, newline }: RawFile): Promise<void> {
  const folder = join(dir, '.obsidian')
  const target = join(folder, 'bookmarks.json')
  const temp = join(
    folder,
    `bookmarks.json.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`,
  )
  await mkdir(folder, { recursive: true })
  try {
    await writeFile(temp, JSON.stringify(doc, null, indent) + (newline ? '\n' : ''), 'utf8')
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

/** The write queue per vault directory: a read-modify-write of the file runs after the one before it. */
const writeQueues = new Map<string, Promise<unknown>>()

function serialised<T>(dir: string, task: () => Promise<T>): Promise<T> {
  const key = resolve(dir)
  const run = (writeQueues.get(key) ?? Promise.resolve()).then(task)
  const tail = run.catch(() => undefined)
  writeQueues.set(key, tail)
  void tail.then(() => {
    if (writeQueues.get(key) === tail) writeQueues.delete(key)
  })
  return run
}

/**
 * Appends `bookmark` to `<dir>/.obsidian/bookmarks.json`, creating the file as `{"items":[…]}` when
 * it is absent. It edits the raw JSON, not the parsed list ({@link readBookmarks} drops what it does
 * not know), so every unknown key and entry stays, and the file keeps its indent. A bookmark without
 * a `ctime` gets `Date.now()`. Resolves `false`, writing nothing, when a bookmark of the same
 * `path` or `query` is already there at any depth. Throws on a file that is not a JSON object.
 * Calls for one directory run one after the other within this process; another process editing the
 * same file (Obsidian itself) is not locked out.
 */
export function addBookmark(dir: string, bookmark: VaultBookmark): Promise<boolean> {
  return serialised(dir, async () => {
    const file = await readRaw(dir)
    const items = (file.doc['items'] ??= []) as unknown[]
    if (bookmark.type !== 'group' && has(items, bookmark)) return false
    items.push({ ctime: Date.now(), ...bookmark })
    await writeRaw(dir, file)
    return true
  })
}

/** True when `items`, groups included, holds an entry of `bookmark`'s type and target. */
function has(items: readonly unknown[], bookmark: VaultBookmark): boolean {
  return items.some(
    (item) =>
      isRawEntry(item) &&
      (sameBookmarkTarget(item, bookmark) ||
        (Array.isArray(item['items']) && has(item['items'], bookmark))),
  )
}

/**
 * Removes every bookmark `match` names from `<dir>/.obsidian/bookmarks.json`, one inside a group
 * included, and keeps everything else as it is. Resolves `false`, writing nothing, when the file is
 * absent or holds no such bookmark. Throws on a file that is not a JSON object.
 */
export function removeBookmark(dir: string, match: BookmarkMatch): Promise<boolean> {
  return serialised(dir, async () => {
    const file = await readRaw(dir)
    const items = file.doc['items']
    if (!Array.isArray(items) || !prune(items, match)) return false
    await writeRaw(dir, file)
    return true
  })
}
