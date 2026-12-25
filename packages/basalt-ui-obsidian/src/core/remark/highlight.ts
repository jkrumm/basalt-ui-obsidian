/**
 * `remarkObsidianHighlight` — turns Obsidian's `==text==` highlight into an `emphasis` node that
 * `remark-rehype` draws as `<mark>` (`data.hName`). The two `==` may sit in different text nodes of
 * one parent (`==**bold**==`). It reads text nodes only, so a `==` inside inline code or a fence
 * (which carry `value`, not `text` children) is left as written.
 */
import { visit } from 'unist-util-visit'
import type { Emphasis, PhrasingContent, Root } from 'mdast'

import './mdast-data.js'
import { isMathNode } from './math.js'

/** A run of `=` or a line break, kept by `split` as its own piece. */
const SPLIT_RE = /(=+|\n)/
const BOUNDARY_RE = /^=+$|\n/
const SPACE_RE = /\s/

/** Whether the character beside a `==` is content: a non-space, or a node that is not a line break. */
function touches(piece: PhrasingContent | undefined, side: 'first' | 'last'): boolean {
  if (piece === undefined || piece.type === 'break') return false
  if (piece.type !== 'text') return true
  const char = side === 'first' ? piece.value[0] : piece.value.at(-1)
  return char !== undefined && !SPACE_RE.test(char)
}

/** Whether a piece ends an open highlight: one never spans a line or holds another run of `=`. */
function breaksHighlight(piece: PhrasingContent): boolean {
  if (piece.type === 'break') return true
  return piece.type === 'text' && BOUNDARY_RE.test(piece.value)
}

function highlight(children: readonly PhrasingContent[]): PhrasingContent[] {
  const pieces = children.flatMap((child): PhrasingContent[] =>
    child.type === 'text'
      ? child.value
          .split(SPLIT_RE)
          .filter((value) => value !== '')
          .map((value) => ({ type: 'text', value }))
      : [child],
  )
  const out: PhrasingContent[] = []
  /** Where in `out` the open `==` sits. */
  let open: number | undefined

  for (const [index, piece] of pieces.entries()) {
    const delimiter = piece.type === 'text' && piece.value === '=='
    if (delimiter && open !== undefined && out.length > open + 1) {
      if (touches(out.at(-1), 'last')) {
        const inner = out.splice(open).slice(1)
        const mark: Emphasis = { type: 'emphasis', children: inner, data: { hName: 'mark' } }
        out.push(mark)
        open = undefined
        continue
      }
    }
    if (delimiter) {
      open = touches(pieces[index + 1], 'first') ? out.length : undefined
    } else if (breaksHighlight(piece)) {
      open = undefined
    }
    out.push(piece)
  }

  // Neighbouring text is one node again, so the plugins after this one read whole words.
  return out.reduce<PhrasingContent[]>((merged, piece) => {
    const last = merged.at(-1)
    if (last?.type === 'text' && piece.type === 'text') last.value += piece.value
    else merged.push(piece)
    return merged
  }, [])
}

export function remarkObsidianHighlight() {
  return (tree: Root): void => {
    visit(tree, (node) => {
      if (!('children' in node) || isMathNode(node)) return
      if (!node.children.some((child) => child.type === 'text' && child.value.includes('==')))
        return
      node.children = highlight(node.children as PhrasingContent[])
    })
  }
}
