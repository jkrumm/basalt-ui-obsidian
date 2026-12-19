/**
 * `remarkObsidianTag` — marks an inline `#tag` (same rules as `extractInlineTags`) as an
 * `emphasis` node drawn as `<span data-tag="name">#name</span>`. Text inside a link is left alone.
 */
import { findAndReplace } from 'mdast-util-find-and-replace'
import type { Emphasis, Root } from 'mdast'

import { INLINE_TAG_SOURCE, isTagName } from '../tags.js'
import './mdast-data.js'
import { isMathNode } from './math.js'

const TAG_RE = new RegExp(INLINE_TAG_SOURCE, 'gu')

function toTag(_match: string, name: string): Emphasis | false {
  // `false` leaves the text as it was written: no letter, so no tag.
  if (!isTagName(name)) return false
  return {
    type: 'emphasis',
    children: [{ type: 'text', value: `#${name}` }],
    data: { hName: 'span', hProperties: { dataTag: name } },
  }
}

export function remarkObsidianTag() {
  return (tree: Root): void => {
    findAndReplace(tree, [[TAG_RE, toTag]], { ignore: ['link', 'linkReference', isMathNode] })
  }
}
