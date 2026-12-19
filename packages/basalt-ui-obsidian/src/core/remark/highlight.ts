/**
 * `remarkObsidianHighlight` — turns Obsidian's `==text==` highlight into an `emphasis` node that
 * `remark-rehype` draws as `<mark>` (`data.hName`). It reads text nodes only, so a `==` inside
 * inline code or a fence (which carry `value`, not `text` children) is left as written.
 */
import { findAndReplace } from 'mdast-util-find-and-replace'
import type { Emphasis, Root } from 'mdast'

import './mdast-data.js'
import { isMathNode } from './math.js'

// A highlight holds at least one non-space character and never spans a line, as in Obsidian.
const HIGHLIGHT_RE = /==(?=\S)([^=\n]*?\S)==/g

function toMark(_match: string, inner: string): Emphasis {
  return {
    type: 'emphasis',
    children: [{ type: 'text', value: inner }],
    data: { hName: 'mark' },
  }
}

export function remarkObsidianHighlight() {
  return (tree: Root): void => {
    findAndReplace(tree, [[HIGHLIGHT_RE, toMark]], { ignore: [isMathNode] })
  }
}
