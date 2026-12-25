/** Obsidian syntax that showed its markers, or lost text, one test per input. */
import { describe, expect, test } from 'bun:test'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Image, Paragraph, Root } from 'mdast'

import { extractHeadings } from '../../src/core/headings.js'
import { extractLinks } from '../../src/core/links.js'
import {
  remarkObsidianHighlight,
  remarkObsidianImageSize,
  remarkObsidianMath,
} from '../../src/core/remark/index.js'
import { stripMarkdownToText } from '../../src/core/search/strip-markdown.js'
import { previewBody, sliceNote, stripComments } from '../../src/core/slice.js'
import { headingFragment } from '../../src/core/slug.js'

function run(markdown: string): Root {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidianMath)
    .use(remarkObsidianImageSize)
    .use(remarkObsidianHighlight)
  return processor.runSync(processor.parse(markdown), markdown) as Root
}

const firstParagraph = (markdown: string) => run(markdown).children[0] as Paragraph

describe('wikilinks', () => {
  test('a # in the alias', () => {
    expect(extractLinks('[[Note|C# tips]]')).toMatchObject([{ target: 'Note', alias: 'C# tips' }])
  })

  test('in a heading chain the last heading counts', () => {
    expect(extractLinks('[[Note#H1#H2]]')).toMatchObject([{ target: 'Note', anchor: 'H2' }])
  })
})

test('search reads a same-note heading chain as its last heading', () => {
  expect(stripMarkdownToText('[[#Intro#Setup]]')).toBe('Setup')
})

describe('a formatted heading', () => {
  const body = '## **Visible** text\n\nbold section\n\n## See [[Other|the alias]]\n\nlinked section'

  test('its slug is the rendered one', () => {
    expect(extractHeadings(body).map((h) => h.slug)).toEqual(['visible-text', 'see-the-alias'])
  })

  test('an embed and a link find it by the words it shows', () => {
    expect(sliceNote(body, 'visible text')).toContain('bold section')
    expect(sliceNote(body, 'See the alias')).toContain('linked section')
    expect(headingFragment(extractHeadings(body), 'See the alias')).toBe('see-the-alias')
  })
})

describe('image size', () => {
  test('a size after a caption', () => {
    const image = firstParagraph('![a cat|300](a.png)').children[0] as Image
    expect(image.alt).toBe('a cat')
    expect(image.data?.hProperties).toMatchObject({ width: 300 })
  })
})

describe('definitions of a part', () => {
  const body = [
    '## Part',
    '',
    'Claim[^1] and [a link][ref].',
    '',
    '## Notes',
    '',
    '[^1]: The source[^2].',
    '',
    '    Its second paragraph.',
    '[^2]: The deeper one.',
    '[ref]: https://example.com',
    '[^3]: Unused.',
  ].join('\n')

  test('an embedded section keeps what it refers to', () => {
    const part = sliceNote(body, 'Part') ?? ''
    expect(part).toContain('[^1]: The source[^2].\n\n    Its second paragraph.')
    expect(part).toContain('[^2]: The deeper one.')
    expect(part).toContain('[ref]: https://example.com')
    expect(part).not.toContain('Unused')
  })

  test('a preview gets them after it is cut', () => {
    const long = `Claim[^1].\n\n${'word '.repeat(200)}\n\n[^1]: The source.`
    expect(previewBody(long)).toBe('Claim[^1].\n\n[^1]: The source.')
  })
})

describe('display math', () => {
  test.each(['+ b', '- b', '=', '1. b', '> b'])(
    'a formula line %p stays in the formula',
    (line) => {
      const tree = run(`$$\na\n${line}\n$$`)
      expect(tree.children).toHaveLength(1)
      expect((tree.children[0] as Paragraph).children).toMatchObject([{ value: `a\n${line}` }])
    },
  )

  test('in a quote', () => {
    const [quote] = run('> $$\n> a\n> - b\n> $$').children as { children: Paragraph[] }[]
    expect(quote?.children[0]?.children).toMatchObject([{ value: 'a\n- b' }])
  })

  test('$$ in a fence protects nothing', () => {
    const [code] = run('```\n$$\n- a\n$$\n```').children
    expect(code).toMatchObject({ value: '$$\n- a\n$$' })
  })
})

describe('highlight', () => {
  test('around bold', () => {
    expect(firstParagraph('==**x**==').children).toMatchObject([
      { data: { hName: 'mark' }, children: [{ type: 'strong' }] },
    ])
  })

  test('around words and formatting', () => {
    expect(firstParagraph('a ==b *c* d== e').children).toMatchObject([
      { value: 'a ' },
      { data: { hName: 'mark' } },
      { value: ' e' },
    ])
  })
})

describe('%% in code', () => {
  test.each([
    ['a code span wrapped over a line', 'a `one\n%% two` b\n\n## After\n\ntext'],
    ['a list item that opens a fence', '- ```\n  %% x\n  ```\n\n## After\n\ntext'],
    ['two list items that open a fence', '- ```\n  %% x\n  ```\n- ```\n  %% y\n  ```\n\n## After'],
    ['an unclosed fence in an item', '- ```\n  %% x\n\n## After\n\ntext'],
  ])('%s keeps the text and the heading after it', (_name, body) => {
    expect(stripComments(body)).toBe(body)
    expect(extractHeadings(stripComments(body)).map((h) => h.text)).toEqual(['After'])
  })

  test('an unclosed fence ends with its item, so a comment after it is one', () => {
    expect(stripComments('- ```\n  x\n\n%% gone %%')).toBe('- ```\n  x\n\n')
  })

  test('a backtick inside a comment leaves the text after it alone', () => {
    expect(stripComments('%% ` %% kept `a` %% gone %%')).toBe(' kept `a` ')
  })
})
