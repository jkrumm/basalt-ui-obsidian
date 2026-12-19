/**
 * `remarkObsidianBlockId` — Obsidian's block identifier: a trailing ` ^id` on a paragraph or list
 * item, or an `^id` alone on the line after a block (a quote, a table, a list). The marker is taken
 * out of the text and the block gets `id="^id"`, which is the fragment `[[Note#^id]]` links to.
 * Only the id characters Obsidian allows count (letters, digits, `-`).
 */
import { visit } from 'unist-util-visit'
import type { Parent, Root, RootContent } from 'mdast'

import './mdast-data.js'

const TRAILING_ID_RE = /(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/
const ONLY_ID_RE = /^\^([A-Za-z0-9-]+)$/

function setId(node: RootContent, id: string): void {
  node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id: `^${id}` } }
}

/** The id a paragraph ends with, taken out of its last text node; `undefined` when it has none. */
function takeTrailingId(paragraph: Parent): string | undefined {
  const last = paragraph.children.at(-1)
  if (last?.type !== 'text') return undefined
  const match = TRAILING_ID_RE.exec(last.value)
  if (match === null) return undefined
  last.value = last.value.slice(0, match.index)
  return match[1]
}

export function remarkObsidianBlockId() {
  return (tree: Root): void => {
    visit(tree, 'paragraph', (paragraph, index, parent) => {
      if (parent === undefined || index === undefined) return

      // `^id` alone: it names the block before it, and is no content of its own.
      const only = paragraph.children.length === 1 ? paragraph.children[0] : undefined
      const alone = only?.type === 'text' ? ONLY_ID_RE.exec(only.value.trim()) : null
      if (alone !== null && alone[1] !== undefined) {
        const previous = parent.children[index - 1]
        if (previous === undefined) return
        setId(previous, alone[1])
        parent.children.splice(index, 1)
        return index
      }

      const id = takeTrailingId(paragraph)
      if (id === undefined) return
      // The first paragraph of a list item names the item itself.
      if (parent.type === 'listItem' && parent.children[0] === paragraph) setId(parent, id)
      else setId(paragraph, id)
    })
  }
}
