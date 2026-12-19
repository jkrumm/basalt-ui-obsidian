/**
 * Inline `#tag` extraction, with Obsidian's rules: a tag starts at the beginning of a line or after
 * whitespace (so `page#anchor`, `[[Note#Heading]]` and a URL fragment are not tags), holds letters,
 * digits, `_`, `-` and `/` (`project/alpha`, nested to any depth, never ending in `/`), and needs
 * at least one letter (`#1` is not a tag). Comments, fenced code and inline code carry none.
 */
import { stripComments } from './slice.js'
import { stripCode } from './text-utils.js'

/** The tag pattern, shared with `remarkObsidianTag`; group 1 is the name without its `#`. */
export const INLINE_TAG_SOURCE = String.raw`(?<![^\s])#([\p{L}\p{N}_\-/]*[\p{L}\p{N}_\-])`

const LETTER_RE = /\p{L}/u

/** Whether the name a tag match captured is a tag: it holds at least one letter. */
export function isTagName(name: string): boolean {
  return LETTER_RE.test(name)
}

/** Every distinct inline tag of a note body, in order of appearance, without the leading `#`. */
export function extractInlineTags(body: string): readonly string[] {
  const text = stripCode(stripComments(body))
  const seen = new Set<string>()
  for (const match of text.matchAll(new RegExp(INLINE_TAG_SOURCE, 'gu'))) {
    const name = match[1] ?? ''
    if (isTagName(name)) seen.add(name)
  }
  return [...seen]
}
