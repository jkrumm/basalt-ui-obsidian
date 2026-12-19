import { describe, expect, test } from 'bun:test'
import { diffLines } from '../../src/core/diff.js'

describe('diffLines', () => {
  test('a changed line reads as removed, then added', () => {
    expect(diffLines('a\nb\nc', 'a\nx\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'c' },
    ])
  })

  test('keeps the longest common run when lines move', () => {
    expect(
      diffLines('a\nb\nc\nd', 'b\nc\ne\nd').map((line) => `${line.kind} ${line.text}`),
    ).toEqual(['removed a', 'same b', 'same c', 'added e', 'same d'])
  })

  test('an empty side is all added or all removed, and a final newline adds no line', () => {
    expect(diffLines('', 'a\n')).toEqual([{ kind: 'added', text: 'a' }])
    expect(diffLines('a\r\nb\r\n', '')).toEqual([
      { kind: 'removed', text: 'a' },
      { kind: 'removed', text: 'b' },
    ])
    expect(diffLines('a', 'a\n')).toEqual([{ kind: 'same', text: 'a' }])
  })
})
