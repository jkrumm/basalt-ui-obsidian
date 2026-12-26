import { describe, expect, test } from 'bun:test'
import { render, waitFor } from '@testing-library/react'
import { VaultProvider } from '../src/context.js'
import { NoteView } from '../src/render/note-view.js'
import { note, vaultIndex } from './support/vault.js'

const FOLDED = '> [!warning]- Careful\n> body text\n'
const FIRST = note({ path: 'first.md', title: 'First', body: FOLDED })
const SECOND = note({ path: 'second.md', title: 'Second', body: FOLDED })
const index = vaultIndex([FIRST, SECOND])

describe('NoteView — the body of the note on screen', () => {
  test('a folded callout opened in one note is closed in the next', async () => {
    const view = render(
      <VaultProvider index={index}>
        <NoteView note={FIRST} />
      </VaultProvider>,
    )
    const opened = await waitFor(() => {
      const details = view.container.querySelector('details')
      expect(details).not.toBeNull()
      return details as HTMLDetailsElement
    })
    opened.open = true

    view.rerender(
      <VaultProvider index={index}>
        <NoteView note={SECOND} />
      </VaultProvider>,
    )

    await waitFor(() => expect(view.container.querySelector('details')).not.toBeNull())
    expect(view.container.querySelector('details')?.open).toBe(false)
  })
})
