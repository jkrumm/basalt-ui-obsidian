/**
 * Ignore-filter logic for the vault walk: the hardcoded skip list (`.git`, `node_modules`,
 * `.obsidian`, any dotted directory), the public `ignore` option, and Obsidian's `userIgnoreFilters`
 * read from `.obsidian/app.json`. Not part of the public surface — consumed by `vault-reader.ts` only.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const ALWAYS_SKIP_DIRS = new Set(['.git', 'node_modules', '.obsidian'])

/** True for directory names the walk never descends into, regardless of any ignore filter. */
export function isHardSkippedDir(name: string): boolean {
  return ALWAYS_SKIP_DIRS.has(name) || name.startsWith('.')
}

/**
 * Reads `<dir>/.obsidian/app.json` and returns its `userIgnoreFilters` array. Missing or malformed
 * input is not an error — it falls back to an empty list.
 */
export async function readObsidianIgnoreFilters(dir: string): Promise<readonly string[]> {
  try {
    const raw = await readFile(join(dir, '.obsidian', 'app.json'), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return []

    const filters = (parsed as Record<string, unknown>)['userIgnoreFilters']
    if (!Array.isArray(filters)) return []

    return filters.filter((entry): entry is string => typeof entry === 'string')
  } catch {
    return []
  }
}

/** Whether the walk skips a file, or a folder and everything in it. */
export type IgnoreMatcher = {
  /** True when the file at this vault-relative POSIX path (no leading `/`) is ignored. */
  readonly file: (relPath: string) => boolean
  /** True when the folder at this path is ignored, so the walk does not descend into it. */
  readonly folder: (relPath: string) => boolean
}

type PathTest = (path: string) => boolean

/** A public `ignore` entry: an exact file path, or a folder prefix ending in `/`. Case-sensitive. */
function publicEntryMatches(entry: string, relPath: string): boolean {
  if (entry.endsWith('/')) return relPath === entry.slice(0, -1) || relPath.startsWith(entry)
  return relPath === entry
}

/** The tests one `userIgnoreFilters` entry gives: `files` over a file path, `folders` over a folder path plus `/`. */
type ObsidianTests = { readonly files: readonly PathTest[]; readonly folders: readonly PathTest[] }

/**
 * One `userIgnoreFilters` entry, read as Obsidian reads it: `/x/` (longer than two characters) is a
 * case-insensitive regular expression over file paths only, so it hides matching files and never a
 * folder. Any other entry is a case-insensitive path prefix that prunes folders as well. A blank
 * entry matches nothing.
 */
function obsidianEntryTests(raw: string): ObsidianTests {
  const entry = raw.trim()
  if (entry === '') return { files: [], folders: [] }
  if (entry.length > 2 && entry.startsWith('/') && entry.endsWith('/')) {
    return { files: regexTests(entry.slice(1, -1)), folders: [] }
  }
  const prefix = entry.toLowerCase()
  const test: PathTest = (path) => path.toLowerCase().startsWith(prefix)
  return { files: [test], folders: [test] }
}

function regexTests(source: string): readonly PathTest[] {
  try {
    const pattern = new RegExp(source, 'i')
    return [(path) => pattern.test(path)]
  } catch (error) {
    // oxlint-disable-next-line no-console -- a broken pattern is reported here once, then skipped
    console.warn(
      `basalt-ui-obsidian: userIgnoreFilters entry /${source}/ is skipped: ${String(error)}`,
    )
    return []
  }
}

/**
 * Builds the walk's matcher from the public `ignore` option and Obsidian's `userIgnoreFilters`. A
 * folder is tested as its path plus `/` against the prefix entries, so `Private/` and `Private` both
 * prune it. A regular expression entry never prunes a folder: it hides the files its path matches, and
 * a folder whose path it matches is still walked, as Obsidian reads it.
 */
export function createIgnoreMatcher(
  publicEntries: readonly string[],
  obsidianEntries: readonly string[],
): IgnoreMatcher {
  const obsidianTests = obsidianEntries.map(obsidianEntryTests)
  const fileTests = obsidianTests.flatMap((tests) => tests.files)
  const folderTests = obsidianTests.flatMap((tests) => tests.folders)
  const matchesPublic = (relPath: string): boolean =>
    publicEntries.some((entry) => publicEntryMatches(entry, relPath))
  return {
    file: (relPath) => matchesPublic(relPath) || fileTests.some((test) => test(relPath)),
    folder: (relPath) => matchesPublic(relPath) || folderTests.some((test) => test(`${relPath}/`)),
  }
}
