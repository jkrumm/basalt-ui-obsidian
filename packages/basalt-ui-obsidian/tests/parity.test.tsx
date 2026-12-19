/**
 * Obsidian parity: every construct in `parity/constructs.ts`, read from the fixture vault through
 * `readVault` and drawn by `NoteView`. A `failing` construct runs under `test.failing`, so it
 * passes while its check fails and turns red the day the reader gets it right.
 */
import { describe, test } from 'bun:test'
import { render } from '@testing-library/react'
import { join } from 'node:path'

import { readVault } from '../src/core/index.js'
import type { VaultNote } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import type { NoteViewProps } from '../src/render/note-view.js'
import { NoteView } from '../src/render/note-view.js'
import { CONSTRUCTS } from './parity/constructs.js'

const index = await readVault(join(import.meta.dir, 'parity', 'vault'))

function noteAt(path: string): VaultNote {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(`parity fixture missing: ${path}`)
  return note
}

// Resolved at collection time: a missing fixture would otherwise pass silently under `test.failing`.
const targetNote = noteAt('Target.md')
const cases = CONSTRUCTS.map((construct) => ({ construct, note: noteAt(`${construct.id}.md`) }))

/** Only `pic.png` resolves to a served URL: the image-size construct's embed. */
function resolveEmbed(target: string): string | undefined {
  return target === 'pic.png' ? '/pic.png' : undefined
}

function draw(note: VaultNote, props: Partial<NoteViewProps> = {}): HTMLElement {
  const { container } = render(
    <VaultProvider index={index} resolveEmbed={resolveEmbed}>
      <NoteView note={note} {...props} />
    </VaultProvider>,
  )
  return container
}

describe('Obsidian parity', () => {
  for (const { construct, note } of cases) {
    const run = async (): Promise<void> => {
      const container = draw(note, construct.props as Partial<NoteViewProps>)
      const target = draw(targetNote)
      await construct.check({ container, target, index })
    }
    ;(construct.status === 'failing' ? test.failing : test)(construct.id, run)
  }
})
