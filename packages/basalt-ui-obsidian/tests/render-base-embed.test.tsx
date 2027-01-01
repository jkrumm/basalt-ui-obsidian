import { afterAll, describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { fromVaultBundle, toVaultBundle } from '../src/core/search/index.js'
import { NoteView } from '../src/render/note-view.js'

const dir = await mkdtemp(join(tmpdir(), 'base-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

const FILES: Record<string, string> = {
  'Log/Log.base': `filters: file.inFolder("Log") && type == "entry"
views:
  - type: table
    name: All
    order: [file.name, people]
  - type: cards
    name: Person
    filters: file.hasLink(this.file)
    order: [file.name, mood]
`,
  'Log/Index.md': '![[Log.base]]\n',
  'Log/First.md': '---\ntype: entry\nmood: 4\npeople: ["[[Ada]]"]\n---\nText\n',
  'Log/Second.md': '---\ntype: entry\n---\nText\n',
  'People/Ada.md': '![[Log.base#Person]]\n',
  'Broken.base': 'filters: file.nope()\n',
  'Broken.md': '![[Broken.base]]\n',
}
for (const [name, text] of Object.entries(FILES)) {
  await mkdir(dirname(join(dir, name)), { recursive: true })
  await writeFile(join(dir, name), text)
}
// Through the bundle, as the browser gets it.
const index = fromVaultBundle(toVaultBundle(await readVault(dir)))

function draw(path: string): HTMLElement {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(path)
  return render(
    <VaultProvider index={index}>
      <NoteView note={note} />
    </VaultProvider>,
  ).container
}

const base = (container: HTMLElement) => container.querySelector('[data-embed="base"]')

describe('BaseEmbed', () => {
  test('an embedded base lists what its filters select, with the links of a property', () => {
    const container = draw('Log/Index.md')
    const text = base(container)?.textContent ?? ''
    expect(text).toContain('2 notes')
    expect(text).toContain('First')
    expect(text).toContain('Second')
    expect(container.querySelector('td a[href="/People/Ada"]')).toBeTruthy()
  })

  test('#View starts on that view, with this.file as the embedding note', () => {
    const text = base(draw('People/Ada.md'))?.textContent ?? ''
    expect(text).toContain('1 note')
    expect(text).toContain('First')
    expect(text).not.toContain('Second')
  })

  test('a base the reader cannot read says what it cannot', () => {
    const text = base(draw('Broken.md'))?.textContent ?? ''
    expect(text).toContain('the function nope()')
    expect(text).not.toContain('notes')
  })
})
