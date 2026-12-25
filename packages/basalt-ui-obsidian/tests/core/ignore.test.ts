import { describe, expect, spyOn, test } from 'bun:test'
import { createIgnoreMatcher } from '../../src/core/ignore.js'

describe('createIgnoreMatcher: Obsidian userIgnoreFilters', () => {
  test('a /x/ entry is a case-insensitive regular expression over the file path', () => {
    const { file } = createIgnoreMatcher([], ['/\\.draft\\.md$/'])

    expect(file('Post.draft.md')).toBe(true)
    expect(file('Post.DRAFT.MD')).toBe(true)
    expect(file('Post.md')).toBe(false)
  })

  test('any other entry is a case-insensitive path prefix', () => {
    const { file, folder } = createIgnoreMatcher([], ['Scratch'])

    expect(file('scratch pad.md')).toBe(true)
    expect(file('Notes/scratch.md')).toBe(false)
    expect(folder('SCRATCH')).toBe(true)
  })

  test('a folder entry ending in / prunes that folder and the files in it', () => {
    const { file, folder } = createIgnoreMatcher([], ['Private/'])

    expect(folder('Private')).toBe(true)
    expect(file('private/Plan.md')).toBe(true)
    expect(folder('Privates')).toBe(false)
  })

  test('entries are trimmed, and a blank one hides nothing', () => {
    const { file, folder } = createIgnoreMatcher([], ['  Drafts/  ', '', '   '])

    expect(file('drafts/a.md')).toBe(true)
    expect(file('Any.md')).toBe(false)
    expect(folder('Any')).toBe(false)
  })

  test('an entry of two characters is a prefix, never an empty pattern', () => {
    const { file } = createIgnoreMatcher([], ['//'])

    expect(file('Any.md')).toBe(false)
  })

  test('a broken pattern is skipped with a warning, and the other entries still apply', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { file } = createIgnoreMatcher([], ['/(unclosed/', 'Private/'])

      expect(file('Private/a.md')).toBe(true)
      expect(file('Open.md')).toBe(false)
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('createIgnoreMatcher: the public ignore option', () => {
  test('an exact file path ignores that file only, case-sensitively', () => {
    const { file } = createIgnoreMatcher(['Sortspec.md'], [])

    expect(file('Sortspec.md')).toBe(true)
    expect(file('sortspec.md')).toBe(false)
    expect(file('Sortspec.md.bak')).toBe(false)
  })

  test('a path ending in / ignores that folder and its files, case-sensitively', () => {
    const { file, folder } = createIgnoreMatcher(['docs/'], [])

    expect(folder('docs')).toBe(true)
    expect(file('docs/a.md')).toBe(true)
    expect(folder('Docs')).toBe(false)
  })
})

describe('createIgnoreMatcher: a /x/ entry hides files, never a folder', () => {
  test('a pattern that matches a folder path does not prune that folder', () => {
    const { file, folder } = createIgnoreMatcher([], ['/^(?!Public\\/Blog\\/)/'])

    expect(folder('Public')).toBe(false)
    expect(file('Public/x.md')).toBe(true)
    expect(file('Public/Blog/a.md')).toBe(false)
  })

  test('a file under a folder that a pattern matches is still hidden', () => {
    const { file, folder } = createIgnoreMatcher([], ['/^Drafts\\//'])

    expect(folder('Drafts')).toBe(false)
    expect(file('Drafts/a.md')).toBe(true)
    expect(file('Notes/a.md')).toBe(false)
  })
})
