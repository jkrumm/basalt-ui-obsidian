import { afterAll, describe, expect, mock, test } from 'bun:test'
import { render } from '@testing-library/react'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { VaultProvider } from '../src/context.js'
import type { VaultEmbed, VaultProviderProps } from '../src/context.js'
import { readVault } from '../src/core/index.js'
import { Markdown } from 'basalt-ui/content'

import { NoEmbeds } from '../src/render/note-embed.js'
import { NoteView } from '../src/render/note-view.js'
import { useObsidianMarkdown } from '../src/render/use-obsidian-markdown.js'

const dir = await mkdtemp(join(tmpdir(), 'embed-slot-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

const FILES: Record<string, string> = {
  'Notes/a.md': 'Before\n\n![[drawing.excalidraw]]\n\nAfter',
  'Notes/sized.md':
    'Sized ![[drawing.excalidraw|300x200]] and ![[Drawings/drawing.excalidraw#page=2]]',
  'Notes/image.md': '![[photo.png]]',
  'Notes/dead.md': '![[nowhere.excalidraw]]',
  'Notes/link.md': '[[drawing.excalidraw]] and [[drawing.excalidraw#page=2|Second page]]',
  'Notes/property.md': '---\nsource: "[[drawing.excalidraw]]"\n---\n\nBody',
  'Drawings/drawing.excalidraw': '{}',
  'Drawings/photo.png': 'png',
}
for (const [name, text] of Object.entries(FILES)) {
  await mkdir(join(dir, name, '..'), { recursive: true })
  await writeFile(join(dir, name), text)
}
const index = await readVault(dir)

/** The body of a link preview, as `LinkPreview` draws it, minus the popover. */
function PreviewBody({ path, text }: { readonly path: string; readonly text: string }) {
  const markdownProps = useObsidianMarkdown({ path, linkPreviews: false })
  return (
    <Markdown {...markdownProps} contentTrust="trusted">
      {text}
    </Markdown>
  )
}

function draw(path: string, props: Partial<VaultProviderProps> = {}): HTMLElement {
  const note = index.byPath.get(path)
  if (note === undefined) throw new Error(path)
  return render(
    <VaultProvider index={index} {...props}>
      <NoteView note={note} />
    </VaultProvider>,
  ).container
}

describe('a plain link to an attachment', () => {
  const links = (container: HTMLElement): [string | null, string | null][] =>
    [...container.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent])

  test('carries the href hrefForFile gives, with the anchor passed along', () => {
    const hrefForFile = (path: string, anchor?: string) =>
      `/draw/${path}${anchor === undefined ? '' : `?${anchor}`}`

    expect(links(draw('Notes/link.md', { hrefForFile }))).toEqual([
      ['/draw/Drawings/drawing.excalidraw', 'drawing.excalidraw'],
      ['/draw/Drawings/drawing.excalidraw?page=2', 'Second page'],
    ])
  })

  test('falls back to the URL resolveEmbed gives', () => {
    const container = draw('Notes/link.md', { resolveEmbed: (target) => `/files/${target}` })

    expect(links(container).map(([href]) => href)).toEqual([
      '/files/drawing.excalidraw',
      '/files/drawing.excalidraw',
    ])
  })

  test('stays text when the host gives no href', () => {
    const container = draw('Notes/link.md')

    expect(links(container)).toEqual([])
    expect(container.textContent).toContain('drawing.excalidraw and Second page')
  })

  test('is a link in the properties list too', () => {
    const note = index.byPath.get('Notes/property.md')
    if (note === undefined) throw new Error('Notes/property.md')
    const { container } = render(
      <VaultProvider index={index} hrefForFile={(path) => `/draw/${path}`}>
        <NoteView note={note} showProperties />
      </VaultProvider>,
    )

    expect(links(container)).toEqual([['/draw/Drawings/drawing.excalidraw', 'drawing.excalidraw']])
  })

  test('an image embed with no URL to draw from links to the hrefForFile page', () => {
    const container = draw('Notes/image.md', { hrefForFile: (path) => `/draw/${path}` })

    expect(container.querySelector('img')).toBeNull()
    expect(links(container)).toEqual([['/draw/Drawings/photo.png', 'photo.png']])
  })

  test('the chip of a file embed links to the hrefForFile page', () => {
    const container = draw('Notes/a.md', { hrefForFile: (path) => `/draw/${path}` })

    expect(container.querySelector('[data-embed="file"] a')?.getAttribute('href')).toBe(
      '/draw/Drawings/drawing.excalidraw',
    )
  })
})

describe('renderEmbed', () => {
  test('is called with the target, the resolved path and the note, and what it returns is drawn', () => {
    const renderEmbed = mock((_embed: VaultEmbed) => <svg data-testid="drawn" />)
    const container = draw('Notes/a.md', { renderEmbed })

    expect(renderEmbed).toHaveBeenCalledTimes(1)
    expect(renderEmbed.mock.calls[0]?.[0]).toEqual({
      target: 'drawing.excalidraw',
      path: 'Drawings/drawing.excalidraw',
      fromPath: 'Notes/a.md',
    })
    expect(container.querySelector('[data-testid="drawn"]')).toBeTruthy()
  })

  test('gets the size and the anchor when the embed writes them', () => {
    const renderEmbed = mock((_embed: VaultEmbed) => null)
    draw('Notes/sized.md', { renderEmbed })

    expect(renderEmbed.mock.calls.map(([embed]) => embed)).toEqual([
      {
        target: 'drawing.excalidraw',
        path: 'Drawings/drawing.excalidraw',
        fromPath: 'Notes/sized.md',
        size: { width: 300, height: 200 },
      },
      {
        target: 'Drawings/drawing.excalidraw',
        path: 'Drawings/drawing.excalidraw',
        fromPath: 'Notes/sized.md',
        anchor: 'page=2',
      },
    ])
  })

  test('inside a link preview (NoEmbeds) the viewer is not called and the chip is drawn', () => {
    const renderEmbed = mock((_embed: VaultEmbed) => <svg data-testid="drawn" />)
    const { container } = render(
      <VaultProvider index={index} renderEmbed={renderEmbed}>
        <NoEmbeds>
          <PreviewBody path="Notes/a.md" text="![[drawing.excalidraw]]" />
        </NoEmbeds>
      </VaultProvider>,
    )

    expect(renderEmbed).not.toHaveBeenCalled()
    expect(container.querySelector('[data-embed="file"]')?.textContent).toBe('drawing.excalidraw')
  })

  test('without it the embed is a chip with the file name', () => {
    const container = draw('Notes/a.md')
    const chip = container.querySelector('[data-embed="file"]')

    expect(chip?.textContent).toBe('drawing.excalidraw')
    expect(chip?.querySelector('a')).toBeNull()
  })

  test('the chip links when resolveEmbed gives a URL', () => {
    const resolveEmbed = mock((target: string) => `/files/${target}`)
    const container = draw('Notes/a.md', { resolveEmbed })

    expect(container.querySelector('[data-embed="file"] a')?.getAttribute('href')).toBe(
      '/files/drawing.excalidraw',
    )
  })

  test('an image embed stays on resolveEmbed and an embed of nothing stays text', () => {
    const renderEmbed = mock((_embed: VaultEmbed) => null)
    const image = draw('Notes/image.md', { renderEmbed, resolveEmbed: (t) => `/files/${t}` })
    expect(image.querySelector('img')?.getAttribute('src')).toBe('/files/photo.png')
    draw('Notes/dead.md', { renderEmbed })

    expect(renderEmbed).not.toHaveBeenCalled()
  })
})
