import { describe, expect, test } from 'bun:test'

import { stripComments } from '../../src/core/slice.js'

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
