import { describe, expect, test } from 'bun:test'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Emphasis, Paragraph, Root } from 'mdast'

import { remarkObsidianHighlight } from '../../src/core/remark/highlight.js'

function run(markdown: string): Root {
  const processor = unified().use(remarkParse).use(remarkObsidianHighlight)
  return processor.runSync(processor.parse(markdown)) as Root
}

function children(markdown: string) {
  return (run(markdown).children[0] as Paragraph).children
}

describe('remarkObsidianHighlight', () => {
  test('==x== becomes an emphasis node drawn as <mark>', () => {
    const [before, mark, after] = children('This is ==marked== text.')
    expect(before).toMatchObject({ type: 'text', value: 'This is ' })
    const node = mark as Emphasis
    expect(node.type).toBe('emphasis')
    expect(node.data?.hName).toBe('mark')
    expect(node.children).toMatchObject([{ type: 'text', value: 'marked' }])
    expect(after).toMatchObject({ type: 'text', value: ' text.' })
  })

  test('several highlights on one line each become a node', () => {
    const marks = children('==a== and ==b==').filter((node) => node.type === 'emphasis')
    expect(marks).toHaveLength(2)
  })

  test('inline code and fences keep their ==', () => {
    const [code] = children('`==x==`')
    expect(code).toMatchObject({ type: 'inlineCode', value: '==x==' })
    const fence = run('```\n==x==\n```').children[0]
    expect(fence).toMatchObject({ type: 'code', value: '==x==' })
  })

  test('an empty or space-padded pair is left alone', () => {
    expect(children('a ==== b')).toMatchObject([{ type: 'text', value: 'a ==== b' }])
    expect(children('a == x == b')).toMatchObject([{ type: 'text', value: 'a == x == b' }])
  })
})
