import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'

import { extractBacklinkContext } from '../../src/core/backlink-context.js'
import { extractHeadings } from '../../src/core/headings.js'
import { extractLinks } from '../../src/core/links.js'
import { buildSnippet } from '../../src/core/search/snippet.js'
import { stripMarkdownToText } from '../../src/core/search/strip-markdown.js'
import { previewBody, sliceNote, stripComments } from '../../src/core/slice.js'
import { stripCode } from '../../src/core/text-utils.js'
import { readVault } from '../../src/core/vault-reader.js'

const targets = (body: string): string[] => extractLinks(body).map((link) => link.target)

describe('underscores in search text', () => {
  test('stay between letters or digits and go where they mark emphasis', () => {
    expect(stripMarkdownToText('Set MY_SERVICE_TOKEN and grün__blau.')).toBe(
      'Set MY_SERVICE_TOKEN and grün__blau.',
    )
    expect(stripMarkdownToText('_one_ __two__ ___three___ (_four_)')).toBe('one two three (four)')
  })
})

describe('fences', () => {
  test.each([
    ['four backticks', '````'],
    ['tildes', '~~~'],
  ])('a fence inside a %s fence flips nothing', (_name, marker) => {
    const body = [
      marker,
      '```',
      '# not a heading',
      '[[Inside]]',
      marker,
      '# Real',
      '[[After]]',
    ].join('\n')
    expect(targets(body)).toEqual(['After'])
    expect(extractHeadings(body).map((heading) => heading.text)).toEqual(['Real'])
    expect(stripMarkdownToText(body)).toBe('Real\nAfter')
    expect(sliceNote(body, 'not a heading')).toBeUndefined()
    expect(stripComments(`${body} %%gone%%`)).not.toContain('gone')
  })

  test('a quoted fence is closed at its own depth and ends where the quote ends', () => {
    expect(targets('> ```\n> > ```\n> [[Inside]]\n> ```\n> [[After]]')).toEqual(['After'])
    expect(targets('> ```\n> [[Inside]]\n\n[[After]]')).toEqual(['After'])
    expect(targets('```\n> ```\n[[Inside]]\n```\n[[After]]')).toEqual(['After'])
  })

  test('a blank line after an unclosed quoted fence ends a preview block', () => {
    expect(previewBody(`> \`\`\`\n> code\n\n${'x'.repeat(800)}`)).toBe('> ```\n> code')
  })
})

describe('comments', () => {
  test('%% in a quoted code block hides nothing', () => {
    const body = '> ```\n> 100%%\n> ```\nAfter.'
    expect(stripComments(body)).toBe(body)
  })

  test('%% in a double-backtick span hides nothing', () => {
    expect(stripComments('A ``%%`` sign.')).toBe('A ``%%`` sign.')
  })

  test('are in neither search text nor headings', async () => {
    const body = 'Shown %%secret%%\n\n%%\n# Hidden\n%%\n\n# Real %%aside%%'
    expect(stripMarkdownToText(body)).toBe('Shown\nReal')
    const vault = await mkdtemp(join(tmpdir(), 'vault-'))
    try {
      await writeFile(join(vault, 'a.md'), body)
      const index = await readVault(vault)
      expect(index.notes[0]?.headings).toEqual([{ depth: 1, text: 'Real', slug: 'real' }])
      expect(index.notes[0]?.body).toContain('%%secret%%')
    } finally {
      await rm(vault, { recursive: true, force: true })
    }
  })
})

describe('snippet title prefix', () => {
  test('is dropped only at a word end', () => {
    expect(buildSnippet('Portfolio review.', 'Port', 'review')).toBe('Portfolio review.')
    expect(buildSnippet('# Port\n\nReview.', 'Port', 'review')).toBe('Review.')
  })
})

describe('double-backtick code', () => {
  test('holds no link and is never the backlink context', () => {
    const body = 'Write ``[[X]]`` to link.\n\nSee [[X]] here.'
    expect(stripCode('a ``[[X]]`` b ``` `` ``` c')).toBe('a  b  c')
    expect(targets('Only ``[[X]]``.')).toEqual([])
    const [link] = extractLinks(body)
    if (link === undefined) throw new Error('no link')
    expect(extractBacklinkContext(body, link)).toBe('See X here.')
  })
})
