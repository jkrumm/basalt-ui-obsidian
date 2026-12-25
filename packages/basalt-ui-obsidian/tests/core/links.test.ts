import { describe, expect, test } from 'bun:test'

import {
  aliasMapOf,
  extractFrontmatterLinks,
  extractLinks,
  readAliases,
  resolveLinkPath,
} from '../../src/core/links.js'

describe('extractLinks', () => {
  test('extracts target, anchor, and alias', () => {
    const [link] = extractLinks('See [[wiki/engineering/index#Setup|Engineering (wiki)]] for more.')
    expect(link).toBeDefined()
    expect(link?.target).toBe('wiki/engineering/index')
    expect(link?.anchor).toBe('Setup')
    expect(link?.alias).toBe('Engineering (wiki)')
    expect(link?.embed).toBe(false)
  })

  test('marks a leading `!` as an embed', () => {
    const [link] = extractLinks('![[wiki/health/peptides/index]]')
    expect(link?.embed).toBe(true)
    expect(link?.target).toBe('wiki/health/peptides/index')
  })

  // Regression: Quartz's `(\|[^...]+)?` alias group requires at least one character, so
  // `[[target|]]` failed to match at all and the edge vanished from the backlink graph. Four such
  // links exist in the reference vault. An empty alias must degrade to "no alias", not to no link.
  test('an empty alias still yields a link, with the target as its own display text', () => {
    const links = extractLinks('see [[remote-dev-orchestration|]] for more')
    expect(links).toHaveLength(1)
    expect(links[0]?.target).toBe('remote-dev-orchestration')
    expect(links[0]?.alias).toBeUndefined()
  })

  test('a link may span a line break', () => {
    const links = extractLinks('([[unattended-boot-posture|unattended boot\nposture]]) trailing')
    expect(links).toHaveLength(1)
    expect(links[0]?.target).toBe('unattended-boot-posture')
  })

  test('a bare target has neither anchor nor alias', () => {
    const [link] = extractLinks('[[Reading List]]')
    expect(link?.target).toBe('Reading List')
    expect(link?.anchor).toBeUndefined()
    expect(link?.alias).toBeUndefined()
  })

  test('strips fenced code blocks before extracting', () => {
    const body = ['```', 'a link like [[Note]]', '```', 'real: [[Real Note]]'].join('\n')
    const links = extractLinks(body)
    expect(links).toHaveLength(1)
    expect(links[0]?.target).toBe('Real Note')
  })

  test('strips inline code spans before extracting', () => {
    const links = extractLinks('write it as `[[Note]]` — real link: [[Real Note]]')
    expect(links).toHaveLength(1)
    expect(links[0]?.target).toBe('Real Note')
  })

  test('multiple links on one line all extract', () => {
    const links = extractLinks('[[One]] and [[Two|Second]] and ![[Three]]')
    expect(links.map((link) => link.target)).toEqual(['One', 'Two', 'Three'])
  })
})

describe('resolveLinkPath', () => {
  const paths = [
    'wiki/index.md',
    'wiki/engineering/index.md',
    'wiki/engineering/keyboard.md',
    'Areas/Engineering/keyboard.md',
    'Areas/Health/Ernährungsplan.md',
  ]

  test('resolves a bare basename', () => {
    expect(resolveLinkPath('index', 'Areas/Health/foo.md', paths)).toBe('wiki/index.md')
  })

  test('resolves a slash-qualified target by suffix', () => {
    expect(resolveLinkPath('engineering/index', 'wiki/index.md', paths)).toBe(
      'wiki/engineering/index.md',
    )
  })

  test('is case-insensitive', () => {
    expect(resolveLinkPath('WIKI/INDEX', 'x.md', paths)).toBe('wiki/index.md')
  })

  test('a trailing .md on the target is tolerated', () => {
    expect(resolveLinkPath('wiki/index.md', 'x.md', paths)).toBe('wiki/index.md')
  })

  test('ties break toward the same folder as fromPath', () => {
    expect(resolveLinkPath('keyboard', 'Areas/Engineering/other.md', paths)).toBe(
      'Areas/Engineering/keyboard.md',
    )
    expect(resolveLinkPath('keyboard', 'wiki/engineering/other.md', paths)).toBe(
      'wiki/engineering/keyboard.md',
    )
  })

  test('ties with no folder match break toward the shortest path', () => {
    expect(resolveLinkPath('keyboard', 'Projects/foo.md', paths)).toBe(
      'wiki/engineering/keyboard.md',
    )
  })

  test('NFC-normalizes both sides — a decomposed target matches a composed path', () => {
    const decomposedTarget = 'Ernährungsplan'.normalize('NFD')
    expect(resolveLinkPath(decomposedTarget, 'x.md', paths)).toBe('Areas/Health/Ernährungsplan.md')
  })

  test('returns undefined for a dead link', () => {
    expect(resolveLinkPath('Nonexistent Note', 'x.md', paths)).toBeUndefined()
  })
})

describe('aliases', () => {
  const paths = ['Target.md', 'Other/Note.md']
  const aliases = new Map([['Target.md', ['Short', 'The Target']]])

  test('a target no basename matches resolves through an alias, case-insensitively', () => {
    expect(resolveLinkPath('short', 'x.md', paths, aliases)).toBe('Target.md')
    expect(resolveLinkPath('The Target', 'x.md', paths, aliases)).toBe('Target.md')
  })

  test('a basename wins over an alias of another note', () => {
    expect(resolveLinkPath('Note', 'x.md', paths, new Map([['Target.md', ['Note']]]))).toBe(
      'Other/Note.md',
    )
  })

  test('without an alias map an alias stays dead', () => {
    expect(resolveLinkPath('Short', 'x.md', paths)).toBeUndefined()
  })

  test('readAliases takes a list or a string, and drops anything else', () => {
    expect(readAliases({ aliases: ['A', ' B ', 3, null, ''] })).toEqual(['A', 'B', '3'])
    expect(readAliases({ aliases: 'Solo' })).toEqual(['Solo'])
    expect(readAliases({ aliases: { a: 1 } })).toEqual([])
    expect(readAliases({})).toEqual([])
  })

  test('aliasMapOf lists only the notes that have an alias', () => {
    const map = aliasMapOf([
      { path: 'a.md', frontmatter: { aliases: ['x'] } },
      { path: 'b.md', frontmatter: {} },
    ])
    expect([...map]).toEqual([['a.md', ['x']]])
  })
})

describe('extractFrontmatterLinks', () => {
  test('reads wikilinks in string values, lists and nested maps', () => {
    const links = extractFrontmatterLinks({
      frontmatter: {
        title: 'plain',
        source: '[[Origin|the origin]]',
        related: ['[[A]]', 'text', '[[B#h]]'],
        meta: { parent: '[[P]]' },
        count: 3,
      },
      block: '',
    })
    expect(links.map((link) => link.target)).toEqual(['Origin', 'A', 'B', 'P'])
    expect(links[0]?.alias).toBe('the origin')
  })

  test('an unquoted `source: [[note]]` (YAML: a list in a list) is still a link', () => {
    const links = extractFrontmatterLinks({
      frontmatter: { source: [['Note|alias']] },
      block: 'source: [[Note|alias]]',
    })
    expect(links).toHaveLength(1)
    expect(links[0]?.target).toBe('Note')
    expect(links[0]?.alias).toBe('alias')
  })

  test('a block item `- [x]` is a list, not a wikilink', () => {
    const links = extractFrontmatterLinks({
      frontmatter: { related: [['Install']] },
      block: 'related:\n  - [Install]',
    })
    expect(links).toEqual([])
  })
})

describe('links in tables', () => {
  test.each([
    ['[[Note\\|alias]]', { target: 'Note', alias: 'alias', embed: false }],
    [
      '[[Note#Heading\\|alias]]',
      { target: 'Note', anchor: 'Heading', alias: 'alias', embed: false },
    ],
    ['![[image.png\\|300]]', { target: 'image.png', alias: '300', embed: true }],
  ])('reads %s with the pipe unescaped and raw verbatim', (raw, expected) => {
    expect(extractLinks(`| a |\n|-|\n| ${raw} |`)).toEqual([{ raw, ...expected }])
  })
})
