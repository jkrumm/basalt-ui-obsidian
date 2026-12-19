import { describe, expect, test } from 'bun:test'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { List, ListItem, Paragraph, Root } from 'mdast'

import { remarkObsidianBlockId } from '../../src/core/remark/block-id.js'

function run(markdown: string): Root {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkObsidianBlockId)
  return processor.runSync(processor.parse(markdown)) as Root
}

describe('remarkObsidianBlockId', () => {
  test('a trailing ^id is cut from the paragraph and becomes its id', () => {
    const paragraph = run('block text ^para').children[0] as Paragraph
    expect(paragraph.children).toMatchObject([{ type: 'text', value: 'block text' }])
    expect(paragraph.data?.hProperties?.['id']).toBe('^para')
  })

  test('a list item takes the id on the item', () => {
    const list = run('- one ^item-1\n- two').children[0] as List
    expect(list.children[0]?.data?.hProperties?.['id']).toBe('^item-1')
    expect(list.children[1]?.data?.hProperties).toBeUndefined()
    const item = list.children[0] as ListItem
    expect((item.children[0] as Paragraph).children).toMatchObject([{ type: 'text', value: 'one' }])
  })

  test('an ^id alone on its line names the block before it and leaves no paragraph', () => {
    const tree = run('> a quote\n\n^quote-id\n\nnext')
    expect(tree.children).toHaveLength(2)
    expect(tree.children[0]?.type).toBe('blockquote')
    expect(tree.children[0]?.data?.hProperties?.['id']).toBe('^quote-id')
  })

  test('a caret that is no trailing id is text', () => {
    const paragraph = run('2^10 is big and x ^ y').children[0] as Paragraph
    expect(paragraph.children).toMatchObject([{ type: 'text', value: '2^10 is big and x ^ y' }])
    expect(paragraph.data).toBeUndefined()
  })
})
