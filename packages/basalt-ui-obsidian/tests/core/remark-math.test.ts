import { describe, expect, test } from 'bun:test'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Paragraph, Root } from 'mdast'

import { remarkObsidianMath } from '../../src/core/remark/math.js'

function run(markdown: string): Root {
  const processor = unified().use(remarkParse).use(remarkObsidianMath)
  return processor.runSync(processor.parse(markdown), markdown) as Root
}

function children(markdown: string) {
  return (run(markdown).children[0] as Paragraph).children
}

describe('remarkObsidianMath', () => {
  test('$tex$ becomes an inline math span holding the TeX as written', () => {
    const [before, math, after] = children('Pythagoras: $a^2+b^2=c^2$.')
    expect(before).toMatchObject({ type: 'text', value: 'Pythagoras: ' })
    expect(math).toMatchObject({
      data: { hName: 'span', hProperties: { dataMath: 'inline' } },
      children: [{ type: 'text', value: 'a^2+b^2=c^2' }],
    })
    expect(after).toMatchObject({ type: 'text', value: '.' })
  })

  test('a paragraph that is one $$tex$$ becomes a block math div, backslashes kept', () => {
    const paragraph = run('$$\\int_0^1 x\\,dx$$').children[0] as Paragraph
    expect(paragraph.data).toMatchObject({ hName: 'div', hProperties: { dataMath: 'block' } })
    expect(paragraph.children).toMatchObject([{ type: 'text', value: '\\int_0^1 x\\,dx' }])
  })

  test('a multi-line display formula keeps its lines', () => {
    const paragraph = run('$$\na &= b \\\\\nc &= d\n$$').children[0] as Paragraph
    expect(paragraph.children).toMatchObject([{ value: 'a &= b \\\\\nc &= d' }])
  })

  test('escapes inside inline math survive', () => {
    const math = children('set $\\{1,2\\}$ here')[1]
    expect(math).toMatchObject({ children: [{ value: '\\{1,2\\}' }] })
  })

  test('prices and an escaped dollar are text', () => {
    expect(children('it costs $5 and then $10')).toMatchObject([
      { type: 'text', value: 'it costs $5 and then $10' },
    ])
    expect(children('a \\$b\\$ c')).toMatchObject([{ type: 'text', value: 'a $b$ c' }])
  })

  test('text around inline math in a blockquote carries no quote markers or entities', () => {
    const quote = run('> [!tip]\n> Use $x$ now\n> second &amp; line').children[0]
    const paragraph = (quote as { children: Paragraph[] }).children[0] as Paragraph
    const text = paragraph.children
      .filter((node) => node.type === 'text')
      .map((node) => (node as { value: string }).value)
      .join('|')
    expect(text).toBe('[!tip]\nUse | now\nsecond & line')
  })

  test('a display formula in a blockquote keeps no quote markers', () => {
    const quote = run('> $$\n> x^2\n> $$').children[0] as { children: Paragraph[] }
    expect(quote.children[0]?.children).toMatchObject([{ type: 'text', value: 'x^2' }])
    expect(quote.children[0]?.data).toMatchObject({ hProperties: { dataMath: 'block' } })
  })

  test('an unknown named reference leaves the node as parsed, a numeric one is decoded', () => {
    const unknown = children('Cost &copy; $x$')
    expect(unknown).toMatchObject([{ type: 'text', value: 'Cost © $x$' }])
    expect(children('A &#8212; $x$')[0]).toMatchObject({ type: 'text', value: 'A — ' })
  })

  test('a > after indent outside a quote stays text', () => {
    const [text] = children('price $x$\n    > note')
    expect(text).toMatchObject({ type: 'text', value: 'price ' })
    const tail = children('price $x$\n    > note').at(-1)
    expect(tail).toMatchObject({ type: 'text', value: '\n> note' })
  })

  test('an escaped ampersand is not decoded twice', () => {
    const node = children('\\&amp;amp; and $x$')[0]
    expect(node).toMatchObject({ type: 'text', value: '&amp;amp; and ' })
  })

  test('a $$…$$ run inside a line of text is one inline formula, no stray dollars', () => {
    const [before, math, after] = children('Energy: $$E=mc^2$$ done.')
    expect(before).toMatchObject({ type: 'text', value: 'Energy: ' })
    expect(math).toMatchObject({ children: [{ value: 'E=mc^2' }] })
    expect(after).toMatchObject({ type: 'text', value: ' done.' })
  })

  test('two formulas in one line are two spans', () => {
    const maths = children('$a$ and $b$').filter((node) => node.type === 'emphasis')
    expect(maths).toHaveLength(2)
  })
})
