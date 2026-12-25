/**
 * Heading slugs. Unicode-aware (letters/digits/marks from any script survive — the target vault
 * has headings like `Hinweise für klare Haut`): lowercase, strip punctuation, collapse whitespace
 * to `-`. `SlugTracker` dedupes repeated slugs within one note the way Obsidian/GitHub do
 * (`-1`, `-2`, … on the second/third occurrence).
 */

import { anchorOf, WIKILINK_RE } from './links.js'
import { INLINE_CODE_RE } from './text-utils.js'
import type { VaultHeading } from './types.js'

const PUNCTUATION_RE = /[^\p{L}\p{M}\p{N}\- ]+/gu
const WHITESPACE_RE = /\s+/g
const REPEAT_HYPHENS_RE = /-+/g
const EDGE_HYPHENS_RE = /^-+|-+$/g

const IMAGE_RE =
  /!\[[^\]]*\]\([^)]*\)|!\[\[[^[\]|#]+\.(?:png|jpe?g|gif|svg|webp|avif)(?:\|[^[\]]*)?\]\]/gi
const MARKDOWN_LINK_RE = /\[([^[\]]*)\](?:\([^)]*\)|\[[^[\]]*\])/g
const STAR_MARKS_RE = /(\*{1,3}|~~|==)(?=\S)(.*?\S)\1/g
const UNDERSCORE_MARKS_RE = /(?<![\p{L}\p{N}])(_{1,3})(?=\S)(.*?\S)\1(?![\p{L}\p{N}])/gu
const ESCAPE_RE = /\\([!-/:-@[-`{-~])/g
/** Stands for a code span or an escaped character while the marks around it are removed. */
const HELD_RE = /\uE000(\d+)\uE001/g

function linkText(_match: string, target?: string, anchor?: string, alias?: string): string {
  const words = alias?.slice(1).trim()
  if (words !== undefined && words !== '') return words
  const name = (target ?? '').trim()
  return name === '' ? (anchorOf(anchor) ?? '') : name.slice(name.lastIndexOf('/') + 1)
}

/**
 * The words a heading shows once rendered: a wikilink's alias, a link's label, no image and no
 * formatting marks. Heading slugs, embed slices and link anchors are all matched on this text.
 */
export function headingText(raw: string): string {
  const held: string[] = []
  const hold = (text: string): string => `\uE000${held.push(text) - 1}\uE001`
  let text = raw
    .replace(INLINE_CODE_RE, (span, ticks: string) =>
      hold(span.slice(ticks.length, -ticks.length).trim()),
    )
    .replace(ESCAPE_RE, (_match, char: string) => hold(char))
    .replace(IMAGE_RE, '')
    .replace(WIKILINK_RE, linkText)
    .replace(MARKDOWN_LINK_RE, '$1')
  let before = ''
  while (before !== text) {
    before = text
    text = text.replace(STAR_MARKS_RE, '$2').replace(UNDERSCORE_MARKS_RE, '$2')
  }
  return text.replace(HELD_RE, (_match, index: string) => held[Number(index)] ?? '').trim()
}

export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(PUNCTUATION_RE, '')
    .replace(WHITESPACE_RE, '-')
    .replace(REPEAT_HYPHENS_RE, '-')
    .replace(EDGE_HYPHENS_RE, '')
}

/**
 * The URL fragment of a wikilink's `#anchor`, which is heading text or a `^` block id: the slug of
 * the heading with that text, else of the heading whose slug the words give (`[[Note#ein aus]]` for
 * `## Ein - Aus`). A block id, and an anchor no heading answers to, stay as written.
 */
export function headingFragment(headings: readonly VaultHeading[], anchor: string): string {
  const wanted = headingText(anchor).toLowerCase()
  const exact =
    headings.find((h) => h.text.toLowerCase() === anchor.toLowerCase()) ??
    headings.find((h) => headingText(h.text).toLowerCase() === wanted)
  if (exact !== undefined) return exact.slug
  const slug = anchor.startsWith('^') ? '' : slugify(headingText(anchor))
  if (slug === '') return anchor
  return headings.find((h) => h.slug === slug)?.slug ?? anchor
}

/**
 * Dedupes repeated slugs within one document. Create one instance per note.
 *
 * Same algorithm as the heading ids `basalt-ui/content`'s `Markdown` renders (`headingSlug` plus a
 * per-document `-1`, `-2` dedupe), which is what keeps a wikilink anchor and the `TableOfContents`
 * target pointing at the same id. basalt-ui 2.x no longer exports its own `SlugTracker`, and this
 * package is React-free by design and could not import it anyway, so the two stay separate copies
 * of one rule.
 */
export class SlugTracker {
  private readonly counts = new Map<string, number>()

  slug(text: string): string {
    const base = slugify(text)
    const seen = this.counts.get(base) ?? 0
    this.counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}
