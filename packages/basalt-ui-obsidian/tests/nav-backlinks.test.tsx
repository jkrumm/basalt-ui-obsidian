import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import type { VaultIndex, VaultLink, VaultNote } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import { Backlinks } from '../src/nav/backlinks.js'

function note(path: string, title?: string, body = ''): VaultNote {
  const basename = path.slice(path.lastIndexOf('/') + 1, -3)
  return {
    path,
    slug: path.slice(0, -3),
    basename,
    title: title ?? basename,
    frontmatter: {},
    body,
    headings: [],
    links: [],
    tags: [],
  }
}

function link(target: string, resolvedPath: string, alias?: string): VaultLink {
  return {
    raw: `[[${target}]]`,
    target,
    embed: false,
    resolvedPath,
    ...(alias !== undefined && { alias }),
  }
}

const TARGET = note('wiki/health/peptides/index.md', 'Peptides')
const SOURCE_A = note('wiki/health/index.md', 'Health')
const SOURCE_B = note('Areas/Training.md', 'Training')

function buildIndex(notes: readonly VaultNote[], backlinks: VaultIndex['backlinks']): VaultIndex {
  return {
    notes,
    byPath: new Map(notes.map((n) => [n.path, n])),
    bySlug: new Map(notes.map((n) => [n.slug, n])),
    backlinks,
    tags: new Map(),
    tree: { name: '', path: '', kind: 'folder', children: [] },
    resolve: () => undefined,
  }
}

function renderBacklinks(backlinks: VaultIndex['backlinks']) {
  const index = buildIndex([TARGET, SOURCE_A, SOURCE_B], backlinks)
  return render(
    <VaultProvider index={index}>
      <Backlinks path={TARGET.path} />
    </VaultProvider>,
  )
}

describe('Backlinks', () => {
  test('renders nothing when the note has no backlinks', () => {
    renderBacklinks(new Map())
    expect(screen.queryByText('Linked mentions')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  test('groups multiple links from the same source under one entry', () => {
    const backlinks = new Map([
      [
        TARGET.path,
        [
          { from: SOURCE_A.path, link: link('peptides/index', TARGET.path) },
          {
            from: SOURCE_A.path,
            link: link('peptides/index', TARGET.path, 'growth hormone peptides'),
          },
        ],
      ],
    ])
    renderBacklinks(backlinks)

    // One title link plus one context line per source group — never one line per link.
    expect(screen.getAllByText('Health')).toHaveLength(2)
  })

  test("shows the surrounding sentence from the SOURCE note's own body, not the target's title", () => {
    const sourceLink = link('peptides/index', TARGET.path)
    const source: VaultNote = note(
      SOURCE_A.path,
      'Health',
      'Some unrelated opening sentence. See [[peptides/index]] for supplement notes. A trailing sentence.',
    )
    const index = buildIndex(
      [TARGET, source],
      new Map([[TARGET.path, [{ from: source.path, link: sourceLink }]]]),
    )
    render(
      <VaultProvider index={index}>
        <Backlinks path={TARGET.path} />
      </VaultProvider>,
    )

    // The wikilink flattens to its display text (basename, no alias given), same as a rendered
    // note body would show it — not the raw `[[peptides/index]]` syntax.
    expect(screen.getByText('See index for supplement notes.', { exact: false })).toBeDefined()
    // The old bug: every context line read as the CURRENT page's own display text.
    expect(screen.queryByText('Peptides')).toBeNull()
  })

  test("falls back to the source note's own title when the link cannot be located in its body", () => {
    const backlinks = new Map([
      [TARGET.path, [{ from: SOURCE_A.path, link: link('peptides/index', TARGET.path) }]],
    ])
    renderBacklinks(backlinks)

    // The title link plus its (fallback) context line both read "Health" — the fallback is the
    // SOURCE's own title, never the raw link/alias text.
    expect(screen.getAllByText('Health')).toHaveLength(2)
  })

  test('lists each distinct source note once, linked to it', () => {
    const backlinks = new Map([
      [
        TARGET.path,
        [
          { from: SOURCE_A.path, link: link('peptides/index', TARGET.path) },
          { from: SOURCE_B.path, link: link('wiki/health/peptides/index', TARGET.path) },
        ],
      ],
    ])
    renderBacklinks(backlinks)

    const healthLink = screen.getByRole('link', { name: 'Health' })
    expect(healthLink.getAttribute('href')).toBe('/wiki/health/index')
    const trainingLink = screen.getByRole('link', { name: 'Training' })
    expect(trainingLink.getAttribute('href')).toBe('/Areas/Training')
  })
})

describe('Backlinks with given entries', () => {
  // A manifest index: every note body is empty and `backlinks` knows nothing.
  const index = buildIndex([TARGET, SOURCE_A, SOURCE_B], new Map())

  test('renders one row per entry, in the given order, with its context or the source title', () => {
    render(
      <VaultProvider index={index}>
        <Backlinks
          path={TARGET.path}
          given={[
            { from: SOURCE_B.path, context: 'Computed on the server.' },
            { from: 'Areas/Gone.md', context: 'A source the index does not hold.' },
            { from: SOURCE_A.path },
          ]}
        />
      </VaultProvider>,
    )

    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Training', 'Health'])
    expect(screen.getByText('Computed on the server.')).toBeDefined()
    expect(screen.queryByText('A source the index does not hold.')).toBeNull()
    expect(screen.getAllByText('Health')).toHaveLength(2)
  })

  test('ignores the index backlinks and renders nothing for an empty list', () => {
    render(
      <VaultProvider
        index={buildIndex(
          [TARGET, SOURCE_A],
          new Map([[TARGET.path, [{ from: SOURCE_A.path, link: link('x', TARGET.path) }]]]),
        )}
      >
        <Backlinks path={TARGET.path} given={[]} />
      </VaultProvider>,
    )

    expect(screen.queryByText('Linked mentions')).toBeNull()
  })
})
