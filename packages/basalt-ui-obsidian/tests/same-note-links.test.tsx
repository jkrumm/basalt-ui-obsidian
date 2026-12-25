import { afterAll, describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { NoteView } from '../src/render/note-view.js'

const dir = await mkdtemp(join(tmpdir(), 'same-note-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

await writeFile(
  join(dir, 'Note.md'),
  [
    '---',
    'up: "[[#Setup]]"',
    '---',
    '# Setup',
    '## Ein - Aus',
    'Line ^setup',
    '',
    '[[#Setup]] [[Note#^setup]] [[Note#ein aus]] [[#Gone?]] [[]]',
  ].join('\n'),
)
const index = await readVault(dir)
const note = index.byPath.get('Note.md')!

describe('links within one note', () => {
  test('resolve to the note itself, which lists no backlink of its own', () => {
    expect(note.links.find((link) => link.raw === '[[#Setup]]')?.resolvedPath).toBe('Note.md')
    expect(index.backlinks.get('Note.md')).toBeUndefined()
  })

  test('render with the heading slug; a block id and an unknown heading stay as written', () => {
    const { container } = render(
      <VaultProvider index={index}>
        <NoteView note={note} showProperties />
      </VaultProvider>,
    )
    const links = Array.from(
      container.querySelectorAll('[data-properties] a, [data-slot="markdown"] p a'),
    ).map((a) => [a.textContent, decodeURIComponent(a.getAttribute('href') ?? '')])
    expect(links).toEqual([
      ['Setup', '/Note#setup'],
      ['Setup', '/Note#setup'],
      ['Note', '/Note#^setup'],
      ['Note', '/Note#ein-aus'],
      ['Gone?', '/Note#Gone?'],
    ])
  })
})
