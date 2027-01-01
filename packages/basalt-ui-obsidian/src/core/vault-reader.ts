/**
 * `readVault` — walks a directory on disk into a {@link VaultIndex}: every `.md` file parsed into
 * a `VaultNote` (frontmatter, headings, links), plus the `byPath`/`bySlug`/`backlinks`/`tags`
 * indexes and the wikilink `resolve` closure built over the finished note list.
 *
 * When `useObsidianPluginConfig` is on (the default), file-level ignore filters (`userIgnoreFilters`,
 * read as Obsidian reads them, e.g. `sortspec.md`) prune a note from the PUBLIC index (`notes`/`byPath`/link
 * resolution/the tree's own membership) but not from parsing — `sorting-spec` frontmatter is
 * Custom Sort's plugin config, and Obsidian's own ignore filters exist to hide a file from
 * search/graph UI, not to stop its plugins from reading it. So every `.md` file gets parsed
 * (folder-level ignores still prune the walk early either way), and `collectSortingSpecs` scans
 * that full parsed set; only the notes/tree actually exposed on `VaultIndex` are filtered down.
 * `useObsidianPluginConfig: false` turns all of that off at once — no icon read, no sorting-spec
 * collection, AND individually-ignored files pruned during the walk itself, exactly like before
 * this file grew plugin-config awareness.
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { readBookmarks } from './bookmarks.js'
import { normalizeTags, parseFrontmatter } from './frontmatter.js'
import { extractHeadings } from './headings.js'
import { stripComments } from './slice.js'
import type { IgnoreMatcher } from './ignore.js'
import { createIgnoreMatcher, isHardSkippedDir, readObsidianIgnoreFilters } from './ignore.js'
import { aliasMapOf, extractFrontmatterLinks, extractLinks, resolveLinkPath } from './links.js'
import { collectSortingSpecs, readFolderIcons } from './nav-config.js'
import { extractInlineTags } from './tags.js'
import { buildTree } from './tree.js'
import type { ReadVaultOptions, VaultBacklink, VaultIndex, VaultLink, VaultNote } from './types.js'

const MD_EXTENSION_LENGTH = '.md'.length

async function collectPaths(
  dir: string,
  ignore: IgnoreMatcher,
  pruneIgnoredFiles: boolean,
): Promise<{ readonly markdown: string[]; readonly attachments: string[] }> {
  const paths: string[] = []
  const attachments: string[] = []

  async function walk(absDir: string, relDir: string): Promise<void> {
    const entries = await readdir(absDir, { withFileTypes: true })

    for (const entry of entries) {
      const relPath = relDir === '' ? entry.name : `${relDir}/${entry.name}`

      if (entry.isDirectory()) {
        if (isHardSkippedDir(entry.name) || ignore.folder(relPath)) continue
        await walk(join(absDir, entry.name), relPath)
        continue
      }

      if (!entry.isFile()) continue
      if (!entry.name.endsWith('.md')) {
        // An attachment is any other file the vault shows: not a dotfile (`.DS_Store`), not ignored.
        if (!entry.name.startsWith('.') && !ignore.file(relPath)) attachments.push(relPath)
        continue
      }
      // `pruneIgnoredFiles` is false only when plugin-config awareness is on — see the module doc.
      // In that mode an individually-ignored FILE is still collected here, and `isIgnored` is
      // re-applied later to decide what actually lands in the public index.
      if (pruneIgnoredFiles && ignore.file(relPath)) continue
      paths.push(relPath)
    }
  }

  await walk(dir, '')
  return { markdown: paths, attachments: attachments.toSorted() }
}

type PendingNote = {
  readonly path: string
  readonly slug: string
  readonly basename: string
  readonly title: string
  readonly frontmatter: Readonly<Record<string, unknown>>
  readonly body: string
  readonly headings: VaultNote['headings']
  readonly rawLinks: readonly Omit<VaultLink, 'resolvedPath'>[]
  readonly tags: readonly string[]
  readonly mtime: number
}

function toPendingNote(relPath: string, content: string, mtime: number): PendingNote {
  const { frontmatter, block, body } = parseFrontmatter(content)
  const lastSegment = relPath.slice(relPath.lastIndexOf('/') + 1)
  const basename = lastSegment.slice(0, -MD_EXTENSION_LENGTH)
  const titleRaw = frontmatter['title']
  const title = typeof titleRaw === 'string' && titleRaw.trim() !== '' ? titleRaw : basename

  return {
    path: relPath,
    slug: relPath.slice(0, -MD_EXTENSION_LENGTH),
    basename,
    title,
    frontmatter,
    body,
    headings: extractHeadings(stripComments(body)),
    // Body links first: a backlink's context is read from the first link of its source.
    rawLinks: [...extractLinks(body), ...extractFrontmatterLinks({ frontmatter, block })],
    tags: [...new Set([...normalizeTags(frontmatter['tags']), ...extractInlineTags(body)])],
    mtime,
  }
}

export async function readVault(dir: string, options: ReadVaultOptions = {}): Promise<VaultIndex> {
  const useObsidianIgnoreFilters = options.useObsidianIgnoreFilters ?? true
  const useObsidianPluginConfig = options.useObsidianPluginConfig ?? true
  const obsidianFilters = useObsidianIgnoreFilters ? await readObsidianIgnoreFilters(dir) : []
  const ignore = createIgnoreMatcher(options.ignore ?? [], obsidianFilters)
  const icons = useObsidianPluginConfig ? await readFolderIcons(dir) : new Map<string, string>()
  const bookmarks = useObsidianPluginConfig ? await readBookmarks(dir) : []

  const { markdown: relPaths, attachments } = await collectPaths(
    dir,
    ignore,
    !useObsidianPluginConfig,
  )

  const allPending: PendingNote[] = []
  for (const relPath of relPaths) {
    const absPath = join(dir, relPath)
    // `mtimeMs` is fractional on macOS and lands straight in `vault.json` on every build — round it
    // to an integer so an unchanged file produces a stable diff.
    const [content, stats] = await Promise.all([readFile(absPath, 'utf8'), stat(absPath)])
    allPending.push(toPendingNote(relPath, content, Math.round(stats.mtimeMs)))
  }

  // With plugin-config awareness on, `collectMarkdownPaths` above still collects individually
  // -ignored files (their `sorting-spec` frontmatter is wanted below), so file-level ignores prune
  // here instead, AFTER parsing. With it off, `pruneIgnoredFiles` already did this during the walk,
  // so this filter is a no-op — either way `pending` is exactly the old ignore-filtered set.
  const pending = allPending.filter((note) => !ignore.file(note.path))
  const allPaths = pending.map((note) => note.path)
  const aliases = aliasMapOf(pending)

  const notes: VaultNote[] = pending.map((note) => {
    const links: VaultLink[] = note.rawLinks.map((raw) => {
      // A note first; a link or embed that names no note may name an attachment (a drawing, a PDF).
      // `[[#Heading]]` is the note itself; `[[]]` carries no anchor and stays dead.
      const resolvedPath =
        raw.target === '' && raw.anchor !== undefined
          ? note.path
          : (resolveLinkPath(raw.target, note.path, allPaths, aliases) ??
            resolveLinkPath(raw.target, note.path, attachments))
      return { ...raw, ...(resolvedPath !== undefined ? { resolvedPath } : {}) }
    })

    return {
      path: note.path,
      slug: note.slug,
      basename: note.basename,
      title: note.title,
      frontmatter: note.frontmatter,
      body: note.body,
      headings: note.headings,
      links,
      tags: note.tags,
      mtime: note.mtime,
    }
  })

  const byPath = new Map(notes.map((note) => [note.path, note]))
  const bases = new Map(
    await Promise.all(
      attachments
        .filter((path) => path.endsWith('.base'))
        .map(async (path) => [path, await readFile(join(dir, path), 'utf8')] as const),
    ),
  )
  const bySlug = new Map(notes.map((note) => [note.slug, note]))

  const backlinks = new Map<string, VaultBacklink[]>()
  for (const note of notes) {
    for (const link of note.links) {
      // Backlinks stay notes only: an attachment has no page to list them on.
      if (link.resolvedPath === undefined || link.resolvedPath === note.path) continue
      if (!byPath.has(link.resolvedPath)) continue

      const entry: VaultBacklink = { from: note.path, link }
      const existing = backlinks.get(link.resolvedPath)
      if (existing === undefined) backlinks.set(link.resolvedPath, [entry])
      else existing.push(entry)
    }
  }

  const tags = new Map<string, string[]>()
  for (const note of notes) {
    for (const tag of note.tags) {
      const existing = tags.get(tag)
      if (existing === undefined) tags.set(tag, [note.path])
      else existing.push(note.path)
    }
  }

  return {
    notes,
    byPath,
    bySlug,
    backlinks,
    tags,
    bookmarks,
    attachments,
    bases,
    tree: buildTree(notes, {
      icons,
      order: useObsidianPluginConfig ? collectSortingSpecs(allPending) : new Map(),
    }),
    resolve(target: string, fromPath: string): VaultNote | undefined {
      const resolvedPath = resolveLinkPath(target, fromPath, allPaths, aliases)
      return resolvedPath !== undefined ? byPath.get(resolvedPath) : undefined
    },
    resolveFile(target: string, fromPath: string): string | undefined {
      return resolveLinkPath(target, fromPath, attachments)
    },
  }
}
