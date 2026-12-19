import { describe, expect, test } from 'bun:test'

import { PREVIEW_LIMIT, previewBody } from '../../src/core/slice.js'

describe('previewBody', () => {
  test('keeps the first block, then whole blocks while the text stays within the limit', () => {
    const body = ['First block.', 'Second block.', 'x'.repeat(PREVIEW_LIMIT), 'After.'].join('\n\n')
    expect(previewBody(body)).toBe('First block.\n\nSecond block.')
  })

  test('shows the first block in full even when it is over the limit', () => {
    const long = 'y'.repeat(PREVIEW_LIMIT + 50)
    expect(previewBody(`${long}\n\nNext.`)).toBe(long)
  })

  test('a blank line inside a fence does not end a block', () => {
    const body = '```\nline one\n\nline two\n```\n\nAfter the code.'
    expect(previewBody(body)).toBe(body)
  })

  test('comments are removed before the cut', () => {
    expect(previewBody('%%hidden%%Shown.')).toBe('Shown.')
  })

  test('an anchor naming no heading gives no body', () => {
    expect(previewBody('# A\n\ntext', 'Missing')).toBeUndefined()
  })

  test('a section that is blank gives no body', () => {
    expect(previewBody('## A\n\n## B\n\ntext', 'A')).toBeUndefined()
  })

  test('an anchored section is previewed on its own', () => {
    expect(previewBody('Intro.\n\n## Part\n\nInside.\n', 'Part')).toBe('Inside.')
  })
})
