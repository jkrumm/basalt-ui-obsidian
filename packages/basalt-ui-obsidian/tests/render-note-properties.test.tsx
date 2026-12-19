import { afterAll, describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { NoteView } from '../src/render/note-view.js'

const dir = await mkdtemp(join(tmpdir(), 'props-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

await writeFile(join(dir, 'Other.md'), 'Other body\n')
await writeFile(
  join(dir, 'Note.md'),
  [
    '---',
    'title: Shown Title',
    'description: A summary',
    'date: 2026-12-19',
    'tags: [a, b]',
    'aliases: [N]',
    'status: draft',
    'rating: 4',
    'done: false',
    'authors: [Ann, Bo]',
    'related: [[Other]]',
    'quoted: "see [[Other|the other]] and [[Missing]]"',
    'nested:',
    '  inner: 1',
    'empty:',
    '---',
    'Body text',
  ].join('\n'),
)
const index = await readVault(dir)
const note = index.byPath.get('Note.md')!

function draw(showProperties?: boolean): HTMLElement {
  return render(
    <VaultProvider index={index}>
      <NoteView note={note} {...(showProperties !== undefined && { showProperties })} />
    </VaultProvider>,
  ).container
}

function rows(container: HTMLElement): Record<string, string> {
  return Object.fromEntries(
    Array.from(container.querySelectorAll('[data-properties] dt')).map((dt) => [
      dt.textContent ?? '',
      dt.nextElementSibling?.textContent ?? '',
    ]),
  )
}

describe('NoteView showProperties', () => {
  test('is off by default', () => {
    expect(draw().querySelector('[data-properties]')).toBeNull()
    expect(draw(false).querySelector('[data-properties]')).toBeNull()
  })

  test('lists every key the page does not already show', () => {
    expect(rows(draw(true))).toEqual({
      status: 'draft',
      rating: '4',
      done: 'false',
      authors: 'Ann, Bo',
      related: 'Other',
      quoted: 'see the other and Missing',
    })
  })

  test('a wikilink value is a link, a dead one is plain text', () => {
    const container = draw(true)
    const links = Array.from(container.querySelectorAll('[data-properties] a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/Other', '/Other'])
  })
})
