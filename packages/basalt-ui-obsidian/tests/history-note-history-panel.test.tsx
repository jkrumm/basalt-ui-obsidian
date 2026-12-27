import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NoteHistory, Revision } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import { NoteHistoryPanel } from '../src/history/note-history-panel.js'
import type { NoteHistoryPanelProps } from '../src/history/note-history-panel.js'
import { vaultIndex } from './support/vault.js'

const index = vaultIndex()

const revisions: readonly Revision[] = [
  { id: 'two', at: Date.parse('2026-03-02T10:00:00Z'), subject: 'say two' },
  { id: 'one', at: Date.parse('2026-03-01T10:00:00Z'), subject: 'add the note' },
]

const TEXTS: Record<string, string> = {
  one: '---\ntitle: hidden\n---\nOne line.\nStays.\n',
  two: '---\ntitle: hidden\n---\nTwo **bold** lines.\nStays.\n',
}

const history: NoteHistory = {
  list: async (path) => (path === 'a.md' ? revisions : []),
  read: async (_path, id) => TEXTS[id] ?? '',
}

function panel(props: Partial<NoteHistoryPanelProps> = {}) {
  return render(
    <VaultProvider index={index}>
      <NoteHistoryPanel path="a.md" history={history} {...props} />
    </VaultProvider>,
  )
}

const row = (subject: string): Promise<HTMLElement> =>
  screen.findByRole('button', { name: new RegExp(subject) })

/** DiffView draws the changes in its shadow root, which the screen queries do not reach; it loads once shown. */
const diffText = (): string =>
  screen.queryByRole('region', { name: 'Changes' })?.querySelector('diffs-container')?.shadowRoot
    ?.textContent ?? ''

describe('NoteHistoryPanel', () => {
  test('lists the revisions newest first, with nothing shown until one is selected', async () => {
    panel()
    await row('say two')

    const rows = screen.getByRole('list', { name: 'Revisions' }).textContent ?? ''
    expect(rows.indexOf('say two')).toBeLessThan(rows.indexOf('add the note'))
    expect(screen.queryByRole('region', { name: 'Changes' })).toBeNull()
  })

  test('a selected revision draws its changed lines against the one before', async () => {
    panel()
    fireEvent.click(await row('say two'))

    await waitFor(() => {
      expect(diffText()).toContain('One line.')
      expect(diffText()).toContain('Two **bold** lines.')
    })
  })

  test('a changed line that reads like a patch header still draws its text', async () => {
    const TEXTS_EDGE: Record<string, string> = { one: 'Stays.\n-- hidden\n', two: 'Stays.\n' }
    panel({
      history: {
        list: async () => revisions,
        read: async (_path, id) => TEXTS_EDGE[id] ?? '',
      },
    })
    fireEvent.click(await row('say two'))

    await waitFor(() => expect(diffText()).toContain('-- hidden'))
  })

  test('the oldest revision has none to compare with', async () => {
    panel()
    fireEvent.click(await row('add the note'))

    expect(await screen.findByText(/No earlier revision/)).toBeDefined()
  })

  test('Against current compares a revision with the newest one', async () => {
    panel()
    fireEvent.click(await row('add the note'))
    fireEvent.click(await screen.findByRole('button', { name: 'Against current' }))

    await waitFor(() => {
      expect(diffText()).toContain('One line.')
      expect(diffText()).toContain('Two **bold** lines.')
    })
  })

  test('Against current compares with the text the host gives', async () => {
    panel({ currentText: '---\ntitle: hidden\n---\nTwo **bold** lines.\nUnsaved.\n' })
    fireEvent.click(await row('say two'))
    fireEvent.click(await screen.findByRole('button', { name: 'Against current' }))

    await waitFor(() => {
      expect(diffText()).toContain('Stays.')
      expect(diffText()).toContain('Unsaved.')
    })
  })

  test("Against current draws the host's text at once, with no loading state", async () => {
    panel({ currentText: 'Unsaved.' })
    fireEvent.click(await row('say two'))
    fireEvent.click(await screen.findByRole('button', { name: 'Against current' }))

    expect(screen.queryByRole('region', { name: 'Changes' })).not.toBeNull()
  })

  test('the newest revision does not differ from itself', async () => {
    panel()
    fireEvent.click(await row('say two'))
    fireEvent.click(await screen.findByRole('button', { name: 'Against current' }))

    expect(await screen.findByText(/No line differs from the current text/)).toBeDefined()
  })

  test('Text renders the revision as Markdown, without its frontmatter', async () => {
    const { container } = panel()
    fireEvent.click(await row('say two'))
    fireEvent.click(screen.getByRole('button', { name: 'Text' }))

    expect((await screen.findByText('bold')).tagName).toBe('STRONG')
    expect(container.textContent).not.toContain('title: hidden')
  })

  test('draws no Restore button without onRestore', async () => {
    panel()
    fireEvent.click(await row('add the note'))
    await screen.findByText(/No earlier revision/)

    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  })

  test('Restore hands the host the selected revision and its whole text', async () => {
    const restored: [string, string][] = []
    panel({ onRestore: (id, text) => restored.push([id, text]) })
    fireEvent.click(await row('add the note'))
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText(/No earlier revision/)

    expect(restored).toEqual([['one', TEXTS['one'] ?? '']])
  })

  test('Restore is off for the newest revision, which the note already holds', async () => {
    panel({ onRestore: () => {} })
    fireEvent.click(await row('say two'))
    await screen.findByRole('region', { name: 'Changes' })

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Restore' }).disabled).toBe(true)
  })

  test('says so when the note has no revision', async () => {
    panel({ path: 'b.md' })

    expect(await screen.findByText('No history')).toBeDefined()
  })

  test('says why the history failed to load', async () => {
    panel({ history: { ...history, list: () => Promise.reject(new Error('git is missing')) } })

    expect(await screen.findByText('git is missing')).toBeDefined()
  })
})
