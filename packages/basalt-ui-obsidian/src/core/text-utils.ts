/**
 * Small text-processing helpers shared by link extraction and heading extraction. Not part of the
 * public surface.
 */

export const FENCE_RE = /^\s*(```|~~~)/
const INLINE_CODE_RE = /`[^`]*`/g

/**
 * Strips fenced code blocks and inline code spans, so example syntax in prose (e.g. "a link like
 * `[[Note]]`") is never mistaken for a real wikilink.
 *
 * Fences toggle line by line (same as the vault's own lint oracle, `brain/.scripts/vault-lint.mjs`
 * — a fence marker never shares a line with other content). Inline code, however, pairs backticks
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
  let inFence = false

  function flushParagraph(): void {
    if (paragraph.length === 0) return
    kept.push(paragraph.join('\n').replace(INLINE_CODE_RE, replace.span))
    paragraph = []
  }

  for (const line of content.split('\n')) {
    const isFence = FENCE_RE.test(line)
    if (isFence) {
      flushParagraph()
      inFence = !inFence
    }
    if (isFence || inFence) {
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
