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
 */
import { visit } from 'unist-util-visit'
import type { Emphasis, Paragraph, Root, Text } from 'mdast'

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
/** A backslash escape or one of the common character references, decoded in one pass so a decoded `&` is never read as the start of a reference. */
const DECODE_RE = /\\([!-/:-@[-`{-~])|&(amp|lt|gt|quot|apos);/g
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
function decode(_match: string, escaped?: string, entity?: string): string {
  return escaped ?? ENTITIES[entity ?? ''] ?? ''
}

/** What markdown drops from the start of a continuation line: blockquote markers and indentation. */
const CONTINUATION_RE = /\n[ \t>]*/g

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
    if (char !== '$' || next === undefined || next === '$' || SPACE_RE.test(next)) {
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

export function remarkObsidianMath() {
  return (tree: Root, file: { readonly value: unknown }): void => {
    const text = source(file)
    if (text === undefined) return

    visit(tree, 'paragraph', (paragraph) => {
      const raw = rawOf(paragraph, text)?.replace(CONTINUATION_RE, '\n').trim()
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
      const raw = source.replace(CONTINUATION_RE, '\n')
      const spans = inlineSpans(raw)
      if (spans.length === 0) return

      // Text between spans: as parsed when the source needs no decoding, else the source with its
      // escapes and the common character references decoded.
      const plain = (piece: string): string =>
        raw === node.value ? piece : piece.replace(DECODE_RE, decode)
      const pieces: (Text | Emphasis)[] = []
      let cursor = 0
      for (const span of spans) {
        if (span.start > cursor) {
          pieces.push({ type: 'text', value: plain(raw.slice(cursor, span.start)) })
        }
        pieces.push(mathText(span.tex, 'inline'))
        cursor = span.end
      }
      if (cursor < raw.length) pieces.push({ type: 'text', value: plain(raw.slice(cursor)) })

      parent.children.splice(index, 1, ...pieces)
      return index + pieces.length
    })
  }
}
