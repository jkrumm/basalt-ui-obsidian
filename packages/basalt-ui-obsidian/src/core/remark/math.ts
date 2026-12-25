/**
 * `remarkObsidianMath` — Obsidian's `$inline$` and `$$display$$` math. A paragraph that is one
 * `$$…$$` becomes a `div` marked `data-math="block"`; each `$…$` in a text node becomes a `span`
 * marked `data-math="inline"`. Either holds the TeX as its one text child, for a renderer to set.
 *
 * The TeX is read from the source (the node positions into `file.value`), not from the parsed text:
 * markdown has already eaten the backslash of `\,` and `\{`. A `$` opens only before a non-space
 * and closes only after a non-space and before a non-digit, so prices ("$5 and $10") stay text; a
 * `\$` is a dollar sign. This plugin runs first, while text nodes still carry their positions, and
 * the plugins after it skip its nodes (`isMathNode`). Inline math does not cross emphasis: the
 * markdown parser splits a text run at `*…*`, and each piece is read on its own.
 *
 * The text around a span is rebuilt from the source only when the source decodes without loss: a
 * backslash escape, a numeric character reference or one of five named ones (`&amp; &lt; &gt; &quot; &apos;`).
 * A text node holding any other reference is left as the parser made it, with no math drawn in it:
 * wrong text would be worse than an undrawn formula. A blockquote's `> ` markers and any indent are
 * stripped from continuation lines to match the parsed text; outside a blockquote only the indent is.
 */
import { visit } from 'unist-util-visit'
import type { Emphasis, Paragraph, Root, Text } from 'mdast'

import { fenceTracker } from '../text-utils.js'
import './mdast-data.js'

type MathMode = 'inline' | 'block'

/** Whether a node is one this plugin made, whatever its mdast type. */
export function isMathNode(node: { readonly data?: unknown }): boolean {
  const data = node.data as { readonly hProperties?: Readonly<Record<string, unknown>> } | undefined
  return data?.hProperties?.['dataMath'] !== undefined
}

const BLOCK_RE = /^\$\$([\s\S]+?)\$\$$/
const SPACE_RE = /\s/
const DIGIT_RE = /\d/
/** A backslash escape, or a character reference: numeric (groups 2 and 3) or named (group 4). One pass, so a decoded `&` is never read as the start of a reference. */
const DECODE_RE = /\\([!-/:-@[-`{-~])|&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

function codePoint(value: number): string {
  return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '\uFFFD'
}

/** `piece` of source as the parser would read it, or `undefined` for a reference it cannot decode here. */
function decodePiece(piece: string): string | undefined {
  let known = true
  const decoded = piece.replace(
    DECODE_RE,
    (_match, escaped?: string, decimal?: string, hex?: string, name?: string) => {
      if (escaped !== undefined) return escaped
      if (decimal !== undefined) return codePoint(Number(decimal))
      if (hex !== undefined) return codePoint(Number.parseInt(hex, 16))
      const entity = ENTITIES[name ?? '']
      known &&= entity !== undefined
      return entity ?? ''
    },
  )
  return known ? decoded : undefined
}

/** What markdown drops from the start of a continuation line, inside a blockquote and outside one. */
const QUOTED_CONTINUATION_RE = /\n[ \t>]*/g
const CONTINUATION_RE = /\n[ \t]*/g

/** Every node inside a blockquote, so its continuation lines are read with their `> ` markers. */
function nodesInQuotes(tree: Root): WeakSet<object> {
  const quoted = new WeakSet<object>()
  const walk = (node: { readonly children?: readonly object[] }, inQuote: boolean): void => {
    for (const child of node.children ?? []) {
      if (inQuote) quoted.add(child)
      walk(child, inQuote || (child as { type?: string }).type === 'blockquote')
    }
  }
  walk(tree, false)
  return quoted
}

function continuationOf(node: object, quoted: WeakSet<object>): RegExp {
  return quoted.has(node) ? QUOTED_CONTINUATION_RE : CONTINUATION_RE
}

type Span = { readonly start: number; readonly end: number; readonly tex: string }

/** The closing `$` for an opening one at `open`, or -1: not escaped, after a non-space, before a non-digit. */
function findClose(raw: string, open: number): number {
  for (let index = open + 1; index < raw.length; index++) {
    const char = raw[index]
    if (char === '\\') {
      index += 1
      continue
    }
    if (char !== '$') continue
    const before = raw[index - 1] ?? ' '
    const after = raw[index + 1] ?? ''
    if (!SPACE_RE.test(before) && !DIGIT_RE.test(after)) return index
  }
  return -1
}

function inlineSpans(raw: string): Span[] {
  const spans: Span[] = []
  let index = 0
  while (index < raw.length) {
    const char = raw[index]
    if (char === '\\') {
      index += 2
      continue
    }
    const next = raw[index + 1]
    // `$$…$$` inside a line of text is one inline formula, never a stray dollar sign.
    if (char === '$' && next === '$') {
      const close = raw.indexOf('$$', index + 2)
      const tex = close === -1 ? '' : raw.slice(index + 2, close)
      if (tex.trim() === '') {
        index += 2
        continue
      }
      spans.push({ start: index, end: close + 2, tex: tex.trim() })
      index = close + 2
      continue
    }
    if (char !== '$' || next === undefined || SPACE_RE.test(next)) {
      index += 1
      continue
    }
    const close = findClose(raw, index)
    if (close === -1) {
      index += 1
      continue
    }
    spans.push({ start: index, end: close + 1, tex: raw.slice(index + 1, close) })
    index = close + 1
  }
  return spans
}

function mathText(tex: string, mode: MathMode): Emphasis {
  return {
    type: 'emphasis',
    children: [{ type: 'text', value: tex }],
    data: { hName: 'span', hProperties: { dataMath: mode } },
  }
}

function source(file: { readonly value: unknown }): string | undefined {
  return typeof file.value === 'string' ? file.value : undefined
}

function rawOf(node: Text | Paragraph, text: string): string | undefined {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  return start === undefined || end === undefined ? undefined : text.slice(start, end)
}

/** A line that is only `$$`, past its quote markers; 4 spaces of indent would make it code. */
const FORMULA_FENCE_RE = /^((?:[ \t]{0,3}>)*)[ \t]{0,3}\$\$[ \t]*$/
/** The first character of a line that could open a markdown block, its indent and quote markers before it. */
const BLOCK_START_RE = /^((?:[ \t]*>)*[ \t]*)[-+*=#>_`~|:<0-9]/
const BLANK_RE = /^(?:\s|>)*$/

/**
 * `body` with no formula line able to open a markdown block (`+ b` is no list inside `$$`), of the
 * same length: the parser reads this, while every formula is read back from the source as written.
 */
function protectFormulas(body: string): string {
  const lines = body.split('\n')
  const fenced = fenceTracker()
  let open: { readonly at: number; readonly quote: string } | undefined

  lines.forEach((line, index) => {
    if (fenced(line) || BLANK_RE.test(line)) {
      open = undefined
      return
    }
    const quote = FORMULA_FENCE_RE.exec(line)?.[1]
    if (quote === undefined) return
    if (open === undefined) {
      open = { at: index, quote }
      return
    }
    for (let at = open.at + 1; at < index; at++) {
      const inner = lines[at] ?? ''
      // Only the markers past the formula's own quote are part of the formula.
      const own = inner.startsWith(open.quote) ? open.quote.length : 0
      lines[at] = inner.slice(0, own) + inner.slice(own).replace(BLOCK_START_RE, '$1x')
    }
    open = undefined
  })

  return lines.join('\n')
}

/** The part of a unified processor the formula guard wraps; typed here, the core takes no dependency for it. */
type Parsing = { parser?: ((body: string, file: never) => unknown) | undefined }

export function remarkObsidianMath(this: unknown) {
  const processor = this as Parsing
  const parse = processor.parser
  if (parse !== undefined) processor.parser = (body, file) => parse(protectFormulas(body), file)

  return (tree: Root, file: { readonly value: unknown }): void => {
    const text = source(file)
    if (text === undefined) return

    const quoted = nodesInQuotes(tree)

    visit(tree, 'paragraph', (paragraph) => {
      const raw = rawOf(paragraph, text)?.replace(continuationOf(paragraph, quoted), '\n').trim()
      const tex = raw === undefined ? undefined : BLOCK_RE.exec(raw)?.[1]?.trim()
      if (tex === undefined || tex === '' || tex.includes('$$')) return
      paragraph.children = [{ type: 'text', value: tex }]
      paragraph.data = { ...paragraph.data, hName: 'div', hProperties: { dataMath: 'block' } }
    })

    visit(tree, 'text', (node, index, parent) => {
      if (parent === undefined || index === undefined || isMathNode(parent)) return
      const source = rawOf(node, text)
      if (source === undefined) return
      // The parsed value has no `> ` or indent on its continuation lines; the source slice does.
      const raw = source.replace(continuationOf(node, quoted), '\n')
      const spans = inlineSpans(raw)
      if (spans.length === 0) return

      const around: string[] = []
      let cursor = 0
      for (const span of spans) {
        around.push(raw.slice(cursor, span.start))
        cursor = span.end
      }
      around.push(raw.slice(cursor))
      // As parsed when the source needs no decoding, else decoded here; undecodable: leave the node.
      const decoded = around.map((piece) => (raw === node.value ? piece : decodePiece(piece)))
      if (decoded.some((piece) => piece === undefined)) return

      const pieces: (Text | Emphasis)[] = []
      spans.forEach((span, at) => {
        const before = decoded[at]
        if (before !== undefined && before !== '') pieces.push({ type: 'text', value: before })
        pieces.push(mathText(span.tex, 'inline'))
      })
      const rest = decoded.at(-1)
      if (rest !== undefined && rest !== '') pieces.push({ type: 'text', value: rest })

      parent.children.splice(index, 1, ...pieces)
      return index + pieces.length
    })
  }
}
