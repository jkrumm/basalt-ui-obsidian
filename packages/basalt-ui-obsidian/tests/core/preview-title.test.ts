import { describe, expect, test } from 'bun:test'

import { previewBody } from '../../src/core/slice.js'

describe('previewBody with the note title', () => {
  test('drops the leading H1 that repeats the title', () => {
    expect(previewBody('# Finances\n\nBudget.', undefined, 'Finances')).toBe('Budget.')
  })

  test('keeps a leading H1 that says something else', () => {
    expect(previewBody('# Money\n\nBudget.', undefined, 'Finances')).toBe('# Money\n\nBudget.')
  })

  test('still finds an anchor that names the title heading', () => {
    expect(previewBody('# Finances\n\nBudget.', 'Finances', 'Finances')).toBe('Budget.')
  })
})
