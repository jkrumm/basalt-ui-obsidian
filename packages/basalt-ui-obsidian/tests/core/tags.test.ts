import { describe, expect, test } from 'bun:test'

import { extractInlineTags } from '../../src/core/tags.js'

describe('extractInlineTags', () => {
  test('reads a plain and a nested tag', () => {
    expect(extractInlineTags('A paragraph tagged #project/alpha and #todo.')).toEqual([
      'project/alpha',
      'todo',
    ])
  })

  test('allows a tag three levels deep, with digits, _ and -', () => {
    expect(extractInlineTags('#a/b/c #v2_beta-1')).toEqual(['a/b/c', 'v2_beta-1'])
  })

  test('a tag needs a letter', () => {
    expect(extractInlineTags('Issue #123 and #1/2 and #2024')).toEqual([])
  })

  test('a heading, a heading link and a URL fragment are no tags', () => {
    const body =
      '# Heading\n\n## Sub\n\nSee [[Note#Section]] and https://example.com/#anchor and [x](#local).'
    expect(extractInlineTags(body)).toEqual([])
  })

  test('code, fences and comments carry none', () => {
    const body = 'Inline `#code` and %%#hidden%% done\n\n```\n#fenced\n```\n\n#real'
    expect(extractInlineTags(body)).toEqual(['real'])
  })

  test('a trailing slash is not part of the tag, and a repeat counts once', () => {
    expect(extractInlineTags('#a/ then #a')).toEqual(['a'])
  })
})
