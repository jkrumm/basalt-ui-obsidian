/**
 * Small text-processing helpers shared by link extraction and heading extraction. Not part of the
 * public surface.
 */

/** A code span: a run of backticks up to the next run of the same length. */
export const INLINE_CODE_RE = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g

/** The `>` markers that put a line in a quote; their count is the line's depth. */
const QUOTE_PREFIX_RE = /^(?:\s*>)*/

/**
 * A fence line past its quote markers; group 1 is what precedes the fence, list markers included.
 * A backtick fence's info string holds no backtick.
 */
const FENCE_RE = /^(\s*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}(?=[^`]*$)|~{3,})/

/**
 * Says line by line whether a line belongs to fenced code, its fence lines included; feed it every
 * line in order. Only a marker of the opener's character, at least as long, at the same quote depth
 * and with nothing after it closes a fence. A fence opened in a quote also ends where the quote ends,
 * and one opened beside a list marker where the list item ends.
 */
export function fenceTracker(): (line: string) => boolean {
  let open: { readonly marker: string; readonly depth: number; readonly column: number } | undefined

  return (line) => {
    const prefix = QUOTE_PREFIX_RE.exec(line)?.[0] ?? ''
    const depth = prefix.split('>').length - 1
    const rest = line.slice(prefix.length)
    if (open !== undefined && depth < open.depth) open = undefined
    const indent = rest.length - rest.trimStart().length
    if (open !== undefined && rest.trim() !== '' && indent < open.column) open = undefined

    if (open === undefined) {
      const [, before = '', marker] = FENCE_RE.exec(rest) ?? []
      if (marker === undefined) return false
      // Without a list marker there is no item to end with: only a closer ends the fence.
      open = { marker, depth, column: before.trim() === '' ? 0 : before.length }
      return true
    }

    const closer = rest.trim()
    const { marker } = open
    if (depth === open.depth && closer.startsWith(marker)) {
      if ([...closer].every((char) => char === marker[0])) open = undefined
    }
    return true
  }
}

/**
 * Strips fenced code blocks and inline code spans, so example syntax in prose (e.g. "a link like
 * `[[Note]]`") is never mistaken for a real wikilink.
 *
 * Fences are read line by line (`fenceTracker`). Inline code, however, pairs backticks
 * per PARAGRAPH (a run of consecutive non-blank, non-fenced lines) rather than per single line: a
 * markdown inline code span can itself wrap across a soft line break (`` `long/path,\ncontinued`
 * ``), which per-line pairing would desync on, leaking the tail of the span as literal text.
 * Pairing is still bounded to one paragraph, not the whole document, so a genuinely stray/unpaired
 * backtick can only swallow the rest of its own paragraph, never bleed into later ones.
 */
export function stripCode(content: string): string {
  return replaceCode(content, { fencedLine: () => undefined, span: () => '' })
}

/** `content` with every character of code overwritten by a space, so an index into the result is
 * an index into `content` and nothing inside code is found there. */
export function maskCode(content: string): string {
  const blank = (code: string): string => code.replace(/[^\n]/g, ' ')
  return replaceCode(content, { fencedLine: blank, span: blank })
}

/** Walks `content`, handing each fenced line (fence markers included; `undefined` drops it) and
 * each inline code span to the caller. */
function replaceCode(
  content: string,
  replace: {
    readonly fencedLine: (line: string) => string | undefined
    readonly span: (code: string) => string
  },
): string {
  const kept: string[] = []
  let paragraph: string[] = []
  const fenced = fenceTracker()

  function flushParagraph(): void {
    if (paragraph.length === 0) return
    kept.push(paragraph.join('\n').replace(INLINE_CODE_RE, replace.span))
    paragraph = []
  }

  for (const line of content.split('\n')) {
    if (fenced(line)) {
      flushParagraph()
      const replaced = replace.fencedLine(line)
      if (replaced !== undefined) kept.push(replaced)
      continue
    }

    if (line.trim() === '') {
      flushParagraph()
      kept.push(line)
      continue
    }

    paragraph.push(line)
  }

  flushParagraph()
  return kept.join('\n')
}
