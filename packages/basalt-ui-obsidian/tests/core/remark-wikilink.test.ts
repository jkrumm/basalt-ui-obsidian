import { describe, expect, test } from 'bun:test'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Image, Link, Paragraph, Root, Text } from 'mdast'

import { remarkObsidianWikilink } from '../../src/core/remark/wikilink.js'

function run(
  markdown: string,
  resolve: (target: string, anchor?: string) => string | undefined,
): Root {
  const processor = unified().use(remarkParse).use(remarkObsidianWikilink, { resolve })
  const tree = processor.parse(markdown)
  return processor.runSync(tree) as Root
}

/** Dead for every link, so only `resolveEmbed` can produce a url. */
function embed(markdown: string, resolveEmbed: (target: string) => string | undefined): Root {
  const processor = unified()
    .use(remarkParse)
    .use(remarkObsidianWikilink, { resolve: () => undefined, resolveEmbed })
  return processor.runSync(processor.parse(markdown)) as Root
}

function firstParagraphChildren(tree: Root) {
  const paragraph = tree.children[0] as Paragraph
  return paragraph.children
}

describe('remarkObsidianWikilink', () => {
  test('a resolved link becomes a link node with the resolved url', () => {
    const tree = run('[[wiki/engineering/index|Engineering]]', () => '/wiki/engineering')
    const [link] = firstParagraphChildren(tree)
    expect(link?.type).toBe('link')
    const linkNode = link as Link
    expect(linkNode.url).toBe('/wiki/engineering')
    expect((linkNode.children[0] as Text).value).toBe('Engineering')
    expect(linkNode.data?.hProperties?.['dataWikilink']).toBe('')
  })

  test('absent alias uses the target last path segment as link text', () => {
    const tree = run('[[wiki/engineering/index]]', () => '/wiki/engineering')
    const linkNode = firstParagraphChildren(tree)[0] as Link
    expect((linkNode.children[0] as Text).value).toBe('index')
  })

  // Regression: `resolve` is handed the anchor AND the plugin used to append `#${anchor}` again,
  // so every anchored link resolved to `/note#Heading#Heading`. `resolve` owns the whole href.
  test('the resolved url is used verbatim — the plugin never appends the anchor itself', () => {
    const tree = run(
      '[[wiki/index#Setup]]',
      (target, anchor) => `/${target}${anchor !== undefined ? `#${anchor.toLowerCase()}` : ''}`,
    )
    const linkNode = firstParagraphChildren(tree)[0] as Link
    expect(linkNode.url).toBe('/wiki/index#setup')
  })

  test('a resolver that ignores the anchor gets no fragment bolted on', () => {
    const tree = run('[[Note#Heading]]', (target) => `/${target}`)
    expect((firstParagraphChildren(tree)[0] as Link).url).toBe('/Note')
  })

  // Regression: the plugin carried a private copy of the wikilink pattern whose alias group was
  // `+`, so `[[target|]]` matched in `extractLinks` but not here — the index counted an edge the
  // renderer then failed to draw.
  test('an empty alias resolves like a bare link', () => {
    const tree = run('[[remote-dev-orchestration|]]', (target) => `/${target}`)
    const linkNode = firstParagraphChildren(tree)[0] as Link
    expect(linkNode.type).toBe('link')
    expect(linkNode.url).toBe('/remote-dev-orchestration')
    expect((linkNode.children[0] as Text).value).toBe('remote-dev-orchestration')
  })

  test('an unresolved link becomes a plain text node, not a link', () => {
    const tree = run('[[Dead Note]]', () => undefined)
    const [node] = firstParagraphChildren(tree)
    expect(node?.type).toBe('text')
    expect((node as Text).value).toBe('Dead Note')
  })

  test('an image embed with a resolver becomes an image', () => {
    const [image] = firstParagraphChildren(embed('![[assets/diagram.svg]]', (t) => `/files/${t}`))
    expect(image).toMatchObject({
      type: 'image',
      url: '/files/assets/diagram.svg',
      alt: 'diagram.svg',
    })
  })

  test('an image embed without a resolver stays text', () => {
    const [node] = firstParagraphChildren(run('![[diagram.svg]]', () => undefined))
    expect(node).toMatchObject({ type: 'text', value: 'diagram.svg' })
  })

  test('a numeric or WxH alias becomes a size alt, any other alias stays the alt', () => {
    const alt = (markdown: string) =>
      (firstParagraphChildren(embed(markdown, () => '/f'))[0] as Image).alt
    expect(alt('![[a.png|300]]')).toBe('|300')
    expect(alt('![[a.png|300x200]]')).toBe('|300x200')
    expect(alt('![[a.png|A chart]]')).toBe('A chart')
  })

  test('a note embed and a plain link to an image are not turned into images', () => {
    const resolveEmbed = () => '/f'
    for (const markdown of ['![[Some Note]]', '[[diagram.svg]]']) {
      expect(firstParagraphChildren(embed(markdown, resolveEmbed))[0]?.type).toBe('text')
    }
  })

  test('resolve receives the target and anchor separately', () => {
    let received: [string, string | undefined] | undefined
    run('[[Note#Heading]]', (target, anchor) => {
      received = [target, anchor]
      return '/note'
    })
    expect(received).toEqual(['Note', 'Heading'])
  })
})

describe('a link to a heading of the same note', () => {
  test('reads as the heading and hands resolve an empty target', () => {
    const tree = run('[[#Heading]]', (target, anchor) => `/self${target}#${anchor}`)
    const link = firstParagraphChildren(tree)[0] as Link
    expect(link.url).toBe('/self#Heading')
    expect((link.children[0] as Text).value).toBe('Heading')
  })
})
