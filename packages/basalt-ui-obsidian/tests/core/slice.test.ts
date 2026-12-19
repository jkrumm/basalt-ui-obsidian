import { describe, expect, test } from 'bun:test'

import { sliceNote, stripComments } from '../../src/core/slice.js'

describe('stripComments', () => {
  test('removes an inline comment', () => {
    expect(stripComments('Visible text %%aside%% continues.')).toBe('Visible text  continues.')
  })

  test('removes a block comment across blank lines', () => {
    const body = 'before\n\n%%\naside one\n\naside two\n%%\n\nafter'
    const out = stripComments(body)
    expect(out).not.toContain('aside')
    expect(out).toContain('before')
    expect(out).toContain('after')
  })

  test('leaves %% in a fence and in inline code alone', () => {
    const body = '```\n%% kept %%\n```\n\nuse `%%` to start one'
    expect(stripComments(body)).toBe(body)
  })

  test('an unclosed comment runs to the end of the body', () => {
    expect(stripComments('keep\n%% gone\nalso gone')).toBe('keep\n\n')
  })

  test('a body without comments is returned as it is', () => {
    const body = '# Title\n\nplain text with 100% sure\n'
    expect(stripComments(body)).toBe(body)
  })
})

const BODY = [
  '## First',
  '',
  'first text',
  '',
  '## Second',
  '',
  'second text',
  '',
  '### Nested',
  '',
  'nested text',
  '',
  '## Third',
  '',
  'third text',
  '',
  'block text ^para',
  '',
  '- item one ^item',
  '  continued',
  '- item two',
  '',
  '> a quote',
  '',
  '^quote',
].join('\n')

describe('sliceNote', () => {
  test('no anchor is the whole body', () => {
    expect(sliceNote(BODY)).toBe(BODY)
  })

  test('a heading anchor is its section, nested headings included, up to an equal heading', () => {
    const section = sliceNote(BODY, 'second') ?? ''
    expect(section).toContain('second text')
    expect(section).toContain('nested text')
    expect(section).not.toContain('first text')
    expect(section).not.toContain('third text')
    expect(section).not.toContain('## Second')
  })

  test('the last section runs to the end of the body', () => {
    expect(sliceNote(BODY, 'Third')).toContain('block text')
  })

  test('a block anchor is that paragraph, marker removed', () => {
    expect(sliceNote(BODY, '^para')).toBe('block text')
  })

  test('a block anchor on a list item takes its continuation lines only', () => {
    expect(sliceNote(BODY, '^item')).toBe('- item one\n  continued')
  })

  test('an ^id alone on a line names the block above', () => {
    expect(sliceNote(BODY, '^quote')).toBe('> a quote')
  })

  test('a missing heading or block is undefined', () => {
    expect(sliceNote(BODY, 'Nowhere')).toBeUndefined()
    expect(sliceNote(BODY, '^nope')).toBeUndefined()
  })

  test('a # that ends the heading text is part of it, a closing sequence is not', () => {
    expect(sliceNote('## Learning C#\n\nc text\n\n## Next ##\n\nn text', 'Learning C#')).toContain(
      'c text',
    )
    expect(sliceNote('## Next ##\n\nn text', 'Next')).toBe('\nn text')
  })

  test('a heading or id inside a fence is no anchor', () => {
    expect(sliceNote('```\n## Second\n```\n', 'Second')).toBeUndefined()
  })
})
