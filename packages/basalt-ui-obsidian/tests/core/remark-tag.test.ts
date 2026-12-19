import { describe, expect, test } from 'bun:test'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Emphasis, Paragraph, Root } from 'mdast'

import { remarkObsidianTag } from '../../src/core/remark/tag.js'

function children(markdown: string) {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkObsidianTag)
  const tree = processor.runSync(processor.parse(markdown)) as Root
  return (tree.children[0] as Paragraph).children
}

describe('remarkObsidianTag', () => {
  test('a nested tag becomes a span carrying data-tag', () => {
    const node = children('Tagged #project/alpha here').find(
      (n) => n.type === 'emphasis',
    ) as Emphasis
    expect(node.data?.hName).toBe('span')
    expect(node.data?.hProperties?.['dataTag']).toBe('project/alpha')
    expect(node.children).toMatchObject([{ type: 'text', value: '#project/alpha' }])
  })

  test('a number-only hash and a tag inside a link are left alone', () => {
    expect(children('Issue #123')).toMatchObject([{ type: 'text', value: 'Issue #123' }])
    expect(children('[see #tag](https://example.com)').some((n) => n.type === 'emphasis')).toBe(
      false,
    )
  })
})
