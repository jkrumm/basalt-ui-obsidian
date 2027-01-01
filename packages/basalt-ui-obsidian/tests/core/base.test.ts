import { describe, expect, test } from 'bun:test'

import { BaseError, parseBase, runBaseView } from '../../src/core/base.js'
import type { VaultLink, VaultNote } from '../../src/core/types.js'
import { note, vaultIndex } from '../support/vault.js'

const link = (resolvedPath: string): VaultLink => ({
  raw: `[[${resolvedPath}]]`,
  target: resolvedPath,
  embed: false,
  resolvedPath,
})

const entry = (day: string, fields: Partial<VaultNote> = {}): VaultNote =>
  note({
    path: `Log/${day}.md`,
    frontmatter: { type: 'entry', date: day, mood: 3 },
    ...fields,
  })

const person = note('People/Ada.md')
const notes = [
  person,
  entry('2026-01-02', { links: [link('People/Ada.md')], tags: ['trip/north'] }),
  entry('2026-01-03', { frontmatter: { type: 'entry', date: '2026-01-03', open: ['Bo'] } }),
  entry('2026-01-01'),
  note({ path: 'Log/readme.md' }),
]
const index = vaultIndex(notes, {
  resolve: (target) => notes.find((n) => n.basename === target || n.path === target),
})

/** The basenames one view of a base over `filters` shows. */
function names(yaml: string, thisPath = 'People/Ada.md'): string[] {
  const base = parseBase(yaml)
  const view = base.views[0]
  if (view === undefined) throw new Error('no view')
  return runBaseView(base, view, index, thisPath).groups.flatMap((group) =>
    group.rows.map((row) => row.note.basename),
  )
}

const where = (statement: string): string => `filters: ${JSON.stringify(statement)}`

describe('filters', () => {
  test('a file-level and a view filter both hold', () => {
    const yaml = `
filters:
  and:
    - file.inFolder("Log")
    - note.type == "entry"
views:
  - type: table
    name: One
    filters:
      not:
        - date == "2026-01-01"
    sort:
      - property: note.date
        direction: DESC
`
    expect(names(yaml)).toEqual(['2026-01-03', '2026-01-02'])
  })

  test('file.hasLink(this.file) picks the notes that link to the embedding one', () => {
    expect(names(where('file.hasLink(this.file)'))).toEqual(['2026-01-02'])
    expect(names(where('file.hasLink(this.file)'), 'Log/readme.md')).toEqual([])
    expect(names(where('file.hasLink("Ada")'))).toEqual(['2026-01-02'])
  })

  test('list().isEmpty(), comparisons, tags and or', () => {
    expect(names(where('!list(note.open).isEmpty()'))).toEqual(['2026-01-03'])
    expect(names(where('mood > 2 && date >= "2026-01-02"'))).toEqual(['2026-01-02'])
    expect(names(where('file.hasTag("trip") || file.name == "readme.md"'))).toEqual([
      '2026-01-02',
      'readme',
    ])
  })

  test('what it cannot read is named, never an empty result', () => {
    expect(() => names(where('file.matches("x")'))).toThrow('the function matches()')
    expect(() => names(where('formula.total > 1'))).toThrow('formulas')
    expect(() => names(where('mood >'))).toThrow(BaseError)
    expect(() => names('views: [{type: map, name: Where}]')).toThrow('the view type map')
    expect(() => parseBase('views: [')).toThrow('not valid YAML')
  })
})

describe('file properties', () => {
  test('mtime is a date and links are wikilinks; other files are counted, not rows', () => {
    const target = note('Log/target.md')
    const source = note({
      path: 'Log/source.md',
      mtime: Date.UTC(2026, 0, 5, 12),
      links: [link('Log/target.md'), link('Log/scan.pdf')],
    })
    const own = vaultIndex([source, target], {
      attachments: ['Log/files.base', 'Log/scan.pdf', 'Other/map.png'],
      bases: new Map([['Log/files.base', '']]),
    })
    const base = parseBase(`
filters: file.inFolder("Log")
views:
  - type: table
    name: Files
    filters: 'file.mtime > "2026-01-01" || file.ext != "md"'
    order: [file.mtime, file.links]
`)
    const view = base.views[0]
    if (view === undefined) throw new Error('no view')
    const result = runBaseView(base, view, own, 'Log/source.md')
    expect(result.omitted).toBe(1)
    expect(result.groups[0]?.rows[0]?.cells).toEqual([
      new Date(Date.UTC(2026, 0, 5, 12)),
      ['[[Log/target|target]]', '[[Log/scan.pdf|scan]]'],
    ])
  })
})

describe('views', () => {
  test('columns take their displayName, groups and limit follow the view', () => {
    const base = parseBase(`
filters: note.type == "entry"
properties:
  note.date:
    displayName: Day
views:
  - type: table
    name: By mood
    groupBy:
      property: mood
      direction: ASC
    order: [file.name, date]
    limit: 3
`)
    const view = base.views[0]
    if (view === undefined) throw new Error('no view')
    const result = runBaseView(base, view, index, 'People/Ada.md')
    expect(result.columns.map((c) => c.label)).toEqual(['Name', 'Day'])
    expect(result.count).toBe(3)
    expect(result.groups.map((g) => [g.label, g.rows.length])).toEqual([
      ['3', 2],
      ['', 1],
    ])
  })
})
