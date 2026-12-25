/**
 * Wikilink extraction and resolution — the two halves of the oracle's own logic in
 * `brain/.scripts/vault-lint.mjs` (`extractWikilinks` / `resolveWikilinkTarget`), reimplemented
 * here to resolve identically.
 */
import { stripCode } from './text-utils.js'
import type { VaultLink } from './types.js'

// Quartz's wikilink pattern: target / #anchor / |alias as three separate optional groups. Shared
// with `search/strip-markdown.ts`, which needs the same match shape to flatten a link to display
// text.
//
// The alias group is `*`, not Quartz's `+`, so an EMPTY alias still matches. `[[target|]]` is an
// authoring slip Obsidian renders as a link with no visible text — but it is still a link, and
// Quartz's `+` drops the whole match, silently losing the edge from the backlink graph. An empty
// alias normalizes to "no alias" below, so the target renders as its own display text.
//
// Inside a table cell the pipe is written `\|`: neither the target nor the anchor takes that
// backslash, and it stays outside the alias group, so group 3 always starts with `|`.
export const WIKILINK_RE =
  /!?\[\[((?:(?!\\\|)[^[\]|#])+)?(#(?:(?!\\\|)[^[\]|])+)?(?:\\?(\|[^[\]|]*))?\]\]/g

/**
 * The anchor a wikilink's `#…` group names: in a chain (`#H1#H2`) the last heading counts.
 * `undefined` when there is no group.
 */
export function anchorOf(group: string | undefined): string | undefined {
  if (group === undefined) return undefined
  const segments = group.split('#').map((segment) => segment.trim())
  return segments.findLast((segment) => segment !== '') ?? ''
}

/** Note path -> the names its `aliases` frontmatter gives it. Only notes with an alias appear. */
export type AliasMap = ReadonlyMap<string, readonly string[]>

/** A note's `aliases` frontmatter as a string list: a list, or a single string; anything else is none. */
export function readAliases(frontmatter: Readonly<Record<string, unknown>>): readonly string[] {
  const value = frontmatter['aliases']
  const entries = Array.isArray(value) ? value : [value]
  return entries
    .filter(
      (entry): entry is string | number => typeof entry === 'string' || typeof entry === 'number',
    )
    .map((entry) => String(entry).trim())
    .filter((entry) => entry !== '')
}

export function aliasMapOf(
  notes: readonly {
    readonly path: string
    readonly frontmatter: Readonly<Record<string, unknown>>
  }[],
): AliasMap {
  const map = new Map<string, readonly string[]>()
  for (const note of notes) {
    const names = readAliases(note.frontmatter)
    if (names.length > 0) map.set(note.path, names)
  }
  return map
}

export type RawVaultLink = Omit<VaultLink, 'resolvedPath'>

/** Extracts every `[[...]]` / `![[...]]` occurrence from a note body, code spans stripped first. */
export function extractLinks(body: string): RawVaultLink[] {
  const stripped = stripCode(body)
  const links: RawVaultLink[] = []

  for (const match of stripped.matchAll(WIKILINK_RE)) {
    const raw = match[0]
    const target = (match[1] ?? '').trim()
    const anchorGroup = match[2]
    const aliasGroup = match[3]
    const anchor = anchorOf(anchorGroup) ?? ''
    const alias = aliasGroup !== undefined ? aliasGroup.slice(1).trim() : ''

    links.push({
      raw,
      target,
      embed: raw.startsWith('!'),
      ...(anchor !== '' ? { anchor } : {}),
      ...(alias !== '' ? { alias } : {}),
    })
  }

  return links
}

/**
 * Extracts the wikilinks held by frontmatter string values, nested lists and maps included, in
 * document order. An unquoted `source: [[note]]` is YAML for a list holding a list of one string, so
 * a one-string list inside a list reads as that wikilink's body, but only when `block` (the raw
 * frontmatter text) holds `[[<string>]]`: a block item `- [x]` parses to the same shape.
 */
export function extractFrontmatterLinks({
  frontmatter,
  block,
}: {
  readonly frontmatter: Readonly<Record<string, unknown>>
  readonly block: string
}): RawVaultLink[] {
  const links: RawVaultLink[] = []

  function visit(value: unknown, insideList: boolean): void {
    if (typeof value === 'string') {
      links.push(...extractLinks(value))
    } else if (Array.isArray(value)) {
      const [only] = value as unknown[]
      if (
        insideList &&
        value.length === 1 &&
        typeof only === 'string' &&
        block.includes(`[[${only}]]`)
      ) {
        links.push(...extractLinks(`[[${only}]]`))
        return
      }
      for (const entry of value) visit(entry, true)
    } else if (value !== null && typeof value === 'object') {
      for (const entry of Object.values(value)) visit(entry, false)
    }
  }

  visit(frontmatter, false)
  return links
}

/**
 * Resolves a wikilink `target` from `fromPath` against a flat list of vault-relative note paths.
 * Obsidian semantics, matching the oracle exactly:
 *
 * 1. Strip a trailing `.md`.
 * 2. NFC-normalize both the target and every candidate path, compare case-insensitively — the
 *    vault has filenames like `Ernährungsplan.md` written on macOS.
 * 3. A `/`-qualified target matches by SUFFIX against the candidate path (with and without
 *    `.md`); a bare target matches by basename.
 * 4. Multiple candidates: prefer the same folder as `fromPath`, then the shortest path
 *    (Obsidian's `newLinkFormat: "shortest"` behaviour).
 * 5. A target no path matches is tried against `aliases` (a note's `aliases` frontmatter), compared
 *    the same way, and picks among several notes sharing an alias by the same tie-break.
 *
 * Returns `undefined` when nothing matches — a dead link.
 */
export function resolveLinkPath(
  target: string,
  fromPath: string,
  paths: readonly string[],
  aliases?: AliasMap,
): string | undefined {
  const cleanTarget = target
    .replace(/\.md$/i, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/^\/+/, '')
  if (cleanTarget === '') return undefined

  const hasSlash = cleanTarget.includes('/')
  const candidates: string[] = []

  for (const path of paths) {
    const lowerPath = path.normalize('NFC').toLowerCase()
    const withoutMd = lowerPath.endsWith('.md') ? lowerPath.slice(0, -3) : lowerPath

    if (hasSlash) {
      if (
        lowerPath === cleanTarget ||
        withoutMd === cleanTarget ||
        lowerPath.endsWith(`/${cleanTarget}`) ||
        withoutMd.endsWith(`/${cleanTarget}`)
      ) {
        candidates.push(path)
      }
      continue
    }

    const slashIndex = withoutMd.lastIndexOf('/')
    const basename = slashIndex === -1 ? withoutMd : withoutMd.slice(slashIndex + 1)
    if (basename === cleanTarget) candidates.push(path)
  }

  if (candidates.length === 0 && aliases !== undefined) {
    for (const [path, names] of aliases) {
      if (names.some((name) => name.normalize('NFC').toLowerCase() === cleanTarget)) {
        candidates.push(path)
      }
    }
  }

  if (candidates.length === 0) return undefined
  if (candidates.length === 1) return candidates[0]

  const fromDirIndex = fromPath.lastIndexOf('/')
  const fromDir = fromDirIndex === -1 ? '' : fromPath.slice(0, fromDirIndex)

  const sameFolder = candidates.filter((candidate) => {
    const dirIndex = candidate.lastIndexOf('/')
    const dir = dirIndex === -1 ? '' : candidate.slice(0, dirIndex)
    return dir === fromDir
  })

  const pool = sameFolder.length > 0 ? sameFolder : candidates
  return pool.toSorted((a, b) => a.length - b.length)[0]
}
