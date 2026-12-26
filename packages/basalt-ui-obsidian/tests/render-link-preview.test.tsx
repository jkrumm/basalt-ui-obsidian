import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import type { VaultNoteLoader } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { NoteView } from '../src/render/note-view.js'

const dir = await mkdtemp(join(tmpdir(), 'link-preview-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

const FILES: Record<string, string> = {
  'Footed.md': 'Host claim[^1] and [[Sourced]].\n\n[^1]: Host source.\n',
  'Sourced.md': 'Linked claim[^1]\n\n[^1]: Linked source.\n',
  'Plain.md': 'See [[Target]] here.\n',
  'Anchored.md': 'See [[Target#Second part]] here.\n',
  'Nested.md': 'See [[Outer]] here.\n',
  'Target.md': 'Opening paragraph of the target.\n\n## Second part\n\nSecond section text.\n',
  'Outer.md': 'Outer opening.\n\n![[Embedded]]\n',
  'Embedded.md': 'Embedded body text.\n',
}
await Promise.all(Object.entries(FILES).map(([name, text]) => writeFile(join(dir, name), text)))
const index = await readVault(dir)

type Preview = boolean | { readonly delay?: number; readonly load?: VaultNoteLoader }

/** The index as a server host sends it: every note, no bodies. */
const bodiless = {
  ...index,
  byPath: new Map([...index.byPath].map(([path, note]) => [path, { ...note, body: '' }])),
}

function drawBodiless(load: VaultNoteLoader, path = 'Plain.md') {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(path)
  return render(
    <VaultProvider index={bodiless} preview={{ delay: 10, load }}>
      <NoteView note={note} />
    </VaultProvider>,
  )
}

const fileText: VaultNoteLoader = async (path) => `---\ntitle: hidden\n---\n${FILES[path] ?? ''}`

function draw(path: string, preview?: Preview) {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(path)
  return render(
    <VaultProvider index={index} {...(preview !== undefined && { preview })}>
      <NoteView note={note} />
    </VaultProvider>,
  )
}

function targetLink(): HTMLElement {
  return screen.getByRole('link', { name: 'Target' })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const originalMatchMedia = window.matchMedia

beforeEach(() => {
  // A pointer that can hover: the preview opens on hover. Touch is tested by pointer type below.
  window.matchMedia = ((query: string) => ({
    media: query,
    matches: query === '(hover: hover)',
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
})

afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
})

describe('LinkPreview', () => {
  test('a vault without preview draws no panel on hover', async () => {
    draw('Plain.md')
    fireEvent.pointerEnter(targetLink(), { pointerType: 'mouse' })
    await sleep(60)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('hover opens the panel after the delay, with the opening text', async () => {
    draw('Plain.md', { delay: 40 })
    fireEvent.pointerEnter(targetLink(), { pointerType: 'mouse' })
    expect(screen.queryByRole('dialog')).toBeNull()
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    expect(panel.textContent).toContain('Opening paragraph of the target.')
  })

  test('a touch never opens the panel on hover', async () => {
    draw('Plain.md', { delay: 10 })
    fireEvent.pointerEnter(targetLink(), { pointerType: 'touch' })
    await sleep(60)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test("a closed link does not read its note's text", async () => {
    let reads = 0
    const target = index.byPath.get('Target.md')!
    const counted = {
      ...target,
      get body() {
        reads += 1
        return target.body
      },
    }
    const host = index.byPath.get('Plain.md')!
    render(
      <VaultProvider
        index={{ ...index, byPath: new Map([...index.byPath, ['Target.md', counted]]) }}
        preview
      >
        <NoteView note={host} />
      </VaultProvider>,
    )
    expect(reads).toBe(0)

    fireEvent.focus(targetLink())

    await waitFor(() => expect(reads > 0).toBe(true))
  })

  test('keyboard focus opens the panel at once', async () => {
    draw('Plain.md', true)
    act(() => targetLink().focus())
    expect(await screen.findByRole('dialog', { name: 'Preview of Target' })).toBeTruthy()
  })

  test('a previewed footnote keeps ids of its own', async () => {
    draw('Footed.md', true)
    fireEvent.focus(screen.getByRole('link', { name: 'Sourced' }))
    await waitFor(() => expect(document.body.textContent?.includes('Linked source.')).toBe(true))
    const ids = [...document.body.querySelectorAll('[id^="user-content-fn"]')].map((el) => el.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
  })

  test('Escape closes the panel', async () => {
    draw('Plain.md', true)
    const link = targetLink()
    act(() => link.focus())
    await screen.findByRole('dialog', { name: 'Preview of Target' })
    fireEvent.keyDown(link, { key: 'Escape' })
    // A boolean, not the node: the first check fails, and formatting a failed DOM matcher can take seconds.
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true))
  })

  test('the link keeps its href and a click is not swallowed', () => {
    draw('Plain.md', true)
    const link = targetLink()
    expect(link.getAttribute('href')).toBe('/Target')
    expect(fireEvent.click(link)).toBe(true)
  })

  test('an anchored link previews only that section', async () => {
    draw('Anchored.md', true)
    act(() => targetLink().focus())
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    expect(panel.textContent).toContain('Second section text.')
    expect(panel.textContent).not.toContain('Opening paragraph of the target.')
  })

  test('with bodies left out, hover shows the text the loader reads', async () => {
    drawBodiless(fileText)
    fireEvent.pointerEnter(targetLink(), { pointerType: 'mouse' })
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    await waitFor(() =>
      expect(panel.textContent?.includes('Opening paragraph of the target.')).toBe(true),
    )
    expect(panel.textContent).not.toContain('title: hidden')
  })

  test('with bodies left out, keyboard focus redraws when the loader resolves', async () => {
    const { promise, resolve } = Promise.withResolvers<string>()
    drawBodiless(() => promise)
    act(() => targetLink().focus())
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    expect(panel.textContent).not.toContain('Opening paragraph')
    act(() => resolve(FILES['Target.md'] ?? ''))
    await waitFor(() =>
      expect(panel.textContent?.includes('Opening paragraph of the target.')).toBe(true),
    )
  })

  test('the loaded text is cut to the linked section', async () => {
    drawBodiless(fileText, 'Anchored.md')
    act(() => targetLink().focus())
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    await waitFor(() => expect(panel.textContent?.includes('Second section text.')).toBe(true))
    expect(panel.textContent).not.toContain('Opening paragraph of the target.')
  })

  test('a loader that fails says why', async () => {
    drawBodiless(() => Promise.reject(new Error('server is down')))
    act(() => targetLink().focus())
    const panel = await screen.findByRole('dialog', { name: 'Preview of Target' })
    await waitFor(() => expect(panel.textContent?.includes('server is down')).toBe(true))
  })

  test('an embed inside the preview is not expanded', async () => {
    draw('Nested.md', true)
    act(() => screen.getByRole('link', { name: 'Outer' }).focus())
    const panel = await screen.findByRole('dialog', { name: 'Preview of Outer' })
    expect(panel.textContent).toContain('Outer opening.')
    expect(panel.textContent).not.toContain('Embedded body text.')
  })
})
