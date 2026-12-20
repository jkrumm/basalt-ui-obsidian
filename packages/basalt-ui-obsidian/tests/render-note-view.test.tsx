import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import type { VaultIndex, VaultNote } from '../src/core/index.js'

import { VaultProvider } from '../src/context.js'
import { NoteView } from '../src/render/note-view.js'

function makeIndex(notes: readonly VaultNote[]): VaultIndex {
  return {
    notes,
    byPath: new Map(notes.map((note) => [note.path, note])),
    bySlug: new Map(notes.map((note) => [note.slug, note])),
    backlinks: new Map(),
    tags: new Map(),
    tree: { name: '', path: '', kind: 'folder', children: [] },
    resolve: () => undefined,
  }
}

const NOTE: VaultNote = {
  path: 'wiki/example.md',
  slug: 'wiki/example',
  basename: 'example',
  title: 'Example Note',
  frontmatter: { description: 'A short description.', date: '2026-01-05' },
  body: '## Heading\n\nSome body text.\n',
  headings: [{ depth: 2, text: 'Heading', slug: 'heading' }],
  links: [],
  tags: [],
}

describe('NoteView', () => {
  test('renders the note title, description, and markdown body', async () => {
    render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} />
      </VaultProvider>,
    )

    expect(await screen.findByText('Example Note')).toBeDefined()
    expect(screen.getByText('A short description.')).toBeDefined()
    expect(await screen.findByText('Some body text.')).toBeDefined()
  })

  test('pins the article measure to 68ch', async () => {
    render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} />
      </VaultProvider>,
    )

    const title = await screen.findByText('Example Note')
    const root = title.closest<HTMLElement>('[style*="--basalt-measure"]')
    expect(root?.style.getPropertyValue('--basalt-measure')).toBe('68ch')
  })

  test('a note without frontmatter description/date omits the meta row', () => {
    const bare: VaultNote = { ...NOTE, frontmatter: {} }
    render(
      <VaultProvider index={makeIndex([bare])}>
        <NoteView note={bare} />
      </VaultProvider>,
    )

    expect(screen.queryByText('A short description.')).toBeNull()
  })
})

describe('NoteView — header slot', () => {
  test('draws the header between the title and the body', async () => {
    const { container } = render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} header={<p data-testid="chips">tag chips</p>} />
      </VaultProvider>,
    )

    const chips = await screen.findByTestId('chips')
    const title = screen.getByText('Example Note')
    const body = await screen.findByText('Some body text.')
    expect(title.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(chips.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelectorAll('[data-testid="chips"]')).toHaveLength(1)
  })

  test('an empty header (null) draws no wrapper', async () => {
    const { container } = render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} header={null} />
      </VaultProvider>,
    )

    expect(await screen.findByText('Some body text.')).toBeDefined()
    expect(container.querySelector('[class*="header"]')).toBeNull()
  })

  test('without a header nothing extra is drawn', async () => {
    render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} />
      </VaultProvider>,
    )

    expect(await screen.findByText('Some body text.')).toBeDefined()
    expect(screen.queryByTestId('chips')).toBeNull()
  })
})

describe('NoteView — duplicate leading heading', () => {
  test('suppresses a body H1 that duplicates the note title', async () => {
    const note: VaultNote = {
      ...NOTE,
      title: 'Engineering (wiki)',
      body: '# Engineering (wiki)\n\nBody text under the duplicate heading.\n',
    }
    const { container } = render(
      <VaultProvider index={makeIndex([note])}>
        <NoteView note={note} />
      </VaultProvider>,
    )

    expect(await screen.findByText('Body text under the duplicate heading.')).toBeDefined()
    // `ArticleLayout`'s own meta header renders the title once — the body's own duplicate must not
    // add a second `<h1>`.
    expect(container.querySelectorAll('h1')).toHaveLength(1)
  })

  test('suppresses a duplicate H1 even when it opens with an inline icon image', async () => {
    const note: VaultNote = {
      ...NOTE,
      title: 'Shyvana',
      body: '# ![icon](https://img.example.com/shyvana.png) Shyvana\n\nJungle champion.\n',
    }
    const { container } = render(
      <VaultProvider index={makeIndex([note])}>
        <NoteView note={note} />
      </VaultProvider>,
    )

    expect(await screen.findByText('Jungle champion.')).toBeDefined()
    expect(container.querySelectorAll('h1')).toHaveLength(1)
  })

  test('keeps a leading H1 that does NOT match the note title', async () => {
    const note: VaultNote = {
      ...NOTE,
      title: 'Example Note',
      body: '# A Different Heading\n\nBody text.\n',
    }
    const { container } = render(
      <VaultProvider index={makeIndex([note])}>
        <NoteView note={note} />
      </VaultProvider>,
    )

    expect(await screen.findByText('A Different Heading')).toBeDefined()
    // One from `ArticleLayout`'s meta header, one from the body's own (non-duplicate) heading.
    expect(container.querySelectorAll('h1')).toHaveLength(2)
  })
})

describe('NoteView — footer slot', () => {
  test('draws the footer after the article, outside it', async () => {
    const { container } = render(
      <VaultProvider index={makeIndex([NOTE])}>
        <NoteView note={NOTE} footer={<p data-testid="appendix">mentions</p>} />
      </VaultProvider>,
    )

    const appendix = await screen.findByTestId('appendix')
    const article = container.querySelector('[data-slot="article-layout"]')
    expect(article?.contains(appendix)).toBe(false)
    expect(
      article !== null &&
        (article.compareDocumentPosition(appendix) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true)
  })
})
