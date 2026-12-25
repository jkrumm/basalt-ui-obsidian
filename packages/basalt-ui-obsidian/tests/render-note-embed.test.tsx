import { afterAll, describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { NoteView } from '../src/render/note-view.js'

const dir = await mkdtemp(join(tmpdir(), 'embed-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

const FILES: Record<string, string> = {
  'Root.md': 'Root text\n\n![[Level1]]\n',
  'Level1.md': 'Level one text\n\n![[Level2]]\n',
  'Level2.md': 'Level two text\n\n![[Level3]]\n',
  'Level3.md': 'Level three text\n',
  'Self.md': 'Self text\n\n![[Self]]\n',
  'Ping.md': 'Ping text\n\n![[Pong]]\n',
  'Pong.md': 'Pong text\n\n![[Ping]]\n',
  'Noted.md': 'Host claim[^1]\n\n![[Source#Part]]\n\n[^1]: Host source.\n',
  'Source.md': '## Part\n\nEmbedded claim[^1]\n\n## Notes\n\n[^1]: Embedded source.\n',
  'Missing.md': '![[Nowhere]]\n',
  'Inline.md': 'Text before ![[Level3]] and after\n',
}
await Promise.all(Object.entries(FILES).map(([name, text]) => writeFile(join(dir, name), text)))
const index = await readVault(dir)

function draw(path: string): HTMLElement {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(path)
  return render(
    <VaultProvider index={index}>
      <NoteView note={note} />
    </VaultProvider>,
  ).container
}

describe('NoteEmbed', () => {
  test('embeds nest two deep and the third level shows its title link only', () => {
    const text = draw('Root.md').textContent ?? ''
    expect(text).toContain('Level one text')
    expect(text).toContain('Level two text')
    expect(text).not.toContain('Level three text')
    expect(text).toContain('Level3')
  })

  test('a note embedding itself draws its title link, not its text again', () => {
    const container = draw('Self.md')
    expect(container.textContent?.match(/Self text/g)).toHaveLength(1)
    expect(container.querySelector('[data-embed="note"] a[href$="/Self"]')).toBeTruthy()
  })

  test('a cycle between two notes stops at the repeat', () => {
    const text = draw('Ping.md').textContent ?? ''
    expect(text.match(/Ping text/g)).toHaveLength(1)
    expect(text.match(/Pong text/g)).toHaveLength(1)
  })

  test('an embedded section keeps its footnote, under ids of its own', () => {
    const container = draw('Noted.md')
    expect(container.textContent).toContain('Embedded source.')
    const ids = [...container.querySelectorAll('[id^="user-content-fn"]')].map((el) => el.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
  })

  test('an embed of a missing note stays plain text', () => {
    const container = draw('Missing.md')
    expect(container.querySelector('[data-embed]')).toBeNull()
  })

  test('an embed inside a line of text is a link, not a block', () => {
    const container = draw('Inline.md')
    expect(container.querySelector('[data-embed]')).toBeNull()
    expect(container.querySelector('a[href$="/Level3"]')).toBeTruthy()
  })
})
