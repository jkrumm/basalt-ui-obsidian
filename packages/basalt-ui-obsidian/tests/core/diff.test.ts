import { describe, expect, test } from 'bun:test'
import { diffLines, unifiedPatch } from '../../src/core/diff.js'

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

  test('unifiedPatch holds every line of the file as one hunk', () => {
    expect(unifiedPatch('a.md', diffLines('a\nb\nc', 'a\nx\nc'))).toBe(
      [
        'diff --git a/a.md b/a.md',
        '--- a/a.md',
        '+++ b/a.md',
        '@@ -1,3 +1,3 @@',
        ' a',
        '-b',
        '+x',
        ' c',
        '',
      ].join('\n'),
    )
  })

  test('an empty side has the 0,0 range', () => {
    expect(unifiedPatch('a.md', diffLines('', 'a\n'))).toContain('@@ -0,0 +1,1 @@')
  })
})
