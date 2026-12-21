/**
 * VaultNav over basalt-ui's `Tree`: what this package adds (folder notes, hrefs, derived selection,
 * the persisted expanded set, counts, icons) and the keys the Issue relies on. `Tree`'s own
 * keyboard and ARIA behaviour is basalt-ui's to test. The fixture rebuilds a MINIMAL version of
 * `buildTree` from `src/core/tree.ts`, which the core barrel does not export; the real one is
 * covered by `tests/core/tree.test.ts`.
 *
 * The tree is windowed: `tests/setup/dom.ts` gives its scroller a height so rows are drawn.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import type { VaultHrefResolver } from '../src/context.js'
import type { VaultIndex, VaultNote, VaultTreeNode } from '../src/core/index.js'
import { VaultProvider } from '../src/context.js'
import { VaultNav } from '../src/nav/vault-nav.js'

function note(path: string, title?: string): VaultNote {
  const basename = path.slice(path.lastIndexOf('/') + 1, -3)
  return {
    path,
    slug: path.slice(0, -3),
    basename,
    title: title ?? basename,
    frontmatter: {},
    body: '',
    headings: [],
    links: [],
    tags: [],
  }
}

type MutableFolder = {
  name: string
  path: string
  folders: Map<string, MutableFolder>
  notes: VaultNote[]
}

function buildTree(notes: readonly VaultNote[]): VaultTreeNode {
  const createFolder = (name: string, path: string): MutableFolder => ({
    name,
    path,
    folders: new Map(),
    notes: [],
  })
  const root = createFolder('', '')

  for (const n of notes) {
    const dirSegments = n.path.split('/').slice(0, -1)
    let current = root
    let currentPath = ''
    for (const segment of dirSegments) {
      currentPath = currentPath === '' ? segment : `${currentPath}/${segment}`
      let next = current.folders.get(segment)
      if (next === undefined) {
        next = createFolder(segment, currentPath)
        current.folders.set(segment, next)
      }
      current = next
    }
    current.notes.push(n)
  }

  const toNode = (folder: MutableFolder): VaultTreeNode => ({
    name: folder.name,
    path: folder.path,
    kind: 'folder',
    children: [
      ...[...folder.folders.values()].map(toNode),
      ...folder.notes.map((n): VaultTreeNode => ({
        name: n.basename,
        path: n.path,
        kind: 'note',
        note: n,
      })),
    ],
  })

  return toNode(root)
}

function buildIndex(notes: readonly VaultNote[]): VaultIndex {
  return {
    notes,
    byPath: new Map(notes.map((n) => [n.path, n])),
    bySlug: new Map(notes.map((n) => [n.slug, n])),
    backlinks: new Map(),
    tags: new Map(),
    tree: buildTree(notes),
    resolve: () => undefined,
  }
}

const NOTES = [
  note('Areas/Gaming/Wild Rift/Wild Rift.md', 'Wild Rift'),
  note('Areas/Gaming/Wild Rift/Runes.md', 'Runes'),
  note('Areas/Gaming/League.md', 'League of Legends'),
  note('Areas/Reading.md', 'Reading'),
  note('Inbox.md', 'Inbox'),
]

/** A tree with one folder and one note both carrying an icon, for the icon-slot tests below. */
function buildIconIndex(): VaultIndex {
  const inbox = note('Inbox.md', 'Inbox')
  const engineering = note('Areas/Engineering.md', 'Engineering')
  const notes = [inbox, engineering]
  return {
    notes,
    byPath: new Map(notes.map((n) => [n.path, n])),
    bySlug: new Map(notes.map((n) => [n.slug, n])),
    backlinks: new Map(),
    tags: new Map(),
    tree: {
      name: '',
      path: '',
      kind: 'folder',
      children: [
        {
          name: 'Areas',
          path: 'Areas',
          kind: 'folder',
          icon: 'LiLightbulb',
          children: [
            { name: 'Engineering', path: 'Areas/Engineering.md', kind: 'note', note: engineering },
          ],
        },
        { name: 'Inbox', path: 'Inbox.md', kind: 'note', note: inbox, icon: 'LiInbox' },
      ],
    },
    resolve: () => undefined,
  }
}

/** The row named `name`. `Tree` names each treeitem by its node. */
function row(name: string): HTMLElement {
  return screen.getByRole('treeitem', { name })
}

function names(): string[] {
  return screen.getAllByRole('treeitem').map((el) => el.getAttribute('aria-label') ?? '')
}

function linkOf(name: string): HTMLAnchorElement | null {
  return row(name).querySelector('a')
}

/** The chevron is `aria-hidden` and unnamed: the box around `Tree`'s right-pointing path. */
function clickChevron(name: string) {
  const box = row(name).querySelector('path[d="m6 4 4 4-4 4"]')?.closest('span')
  if (box === null || box === undefined) throw new Error(`no chevron on ${name}`)
  fireEvent.click(box)
}

/** A key pressed and let go: `Tree`'s engine counts the keys held. */
async function press(element: HTMLElement, key: string, code: string) {
  await act(async () => {
    fireEvent.keyDown(element, { key, code })
  })
  await act(async () => {
    fireEvent.keyUp(element, { key, code })
  })
}

/** The expanded list as the nav wrote it: the `persisted` envelope under `basalt:<key>`. */
const stored = (key: string): unknown =>
  (JSON.parse(localStorage.getItem(`basalt:${key}`) ?? '{"value":[]}') as { value: unknown }).value

type Extra = Partial<ComponentProps<typeof VaultNav>> & {
  readonly storageKey: string
  readonly hrefFor?: VaultHrefResolver
  readonly renderIcon?: (name: string) => ReactNode
  readonly index?: VaultIndex
}

function mount({ hrefFor, renderIcon, index, ...props }: Extra) {
  let navigations = 0
  const view = render(
    <VaultProvider
      index={index ?? buildIndex(NOTES)}
      {...(hrefFor !== undefined && { hrefFor })}
      {...(renderIcon !== undefined && { renderIcon })}
    >
      <VaultNav
        onNavigate={() => {
          navigations += 1
        }}
        {...props}
      />
    </VaultProvider>,
  )
  return { ...view, navigations: () => navigations }
}

const DEEP = 'Areas/Gaming/Wild Rift/Wild Rift.md'

describe('VaultNav', () => {
  beforeEach(() => localStorage.clear())

  test('the active note opens its ancestors, and its folder note is the folder row', () => {
    mount({ storageKey: 'nav-deep', activePath: DEEP })

    expect(names()).toEqual([
      'Areas',
      'Gaming',
      'Wild Rift',
      'Runes',
      'League of Legends',
      'Reading',
      'Inbox',
    ])
    expect(row('Areas').getAttribute('aria-level')).toBe('1')
    expect(row('Runes').getAttribute('aria-level')).toBe('4')
    expect(row('Wild Rift').getAttribute('aria-expanded')).toBe('true')
    expect(row('Runes').getAttribute('aria-expanded')).toBeNull()
  })

  test('folders start collapsed with no active path', () => {
    mount({ storageKey: 'nav-collapsed' })

    expect(names()).toEqual(['Areas', 'Inbox'])
    expect(row('Areas').getAttribute('aria-expanded')).toBe('false')
  })

  test('a folder note makes its folder row a link; a folder without one has none', () => {
    mount({ storageKey: 'nav-links', activePath: DEEP })

    expect(linkOf('Wild Rift')?.getAttribute('href')).toBe('/Areas/Gaming/Wild%20Rift/Wild%20Rift')
    expect(linkOf('Gaming')).toBeNull()
  })

  test('hrefFor may answer with a hash, or with a path that lacks its leading slash', () => {
    mount({ storageKey: 'nav-hash', hrefFor: (n) => `#/${n.basename}` })
    expect(linkOf('Inbox')?.getAttribute('href')).toBe('#/Inbox')
  })

  test('a relative hrefFor path is made root-relative', () => {
    mount({ storageKey: 'nav-relative', hrefFor: (n) => `notes/${n.basename}` })
    expect(linkOf('Inbox')?.getAttribute('href')).toBe('/notes/Inbox')
  })

  test('rows carry no menu button', () => {
    mount({ storageKey: 'nav-nomenu', activePath: DEEP })

    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  test('selection and the active marker follow activePath, never a click', () => {
    mount({ storageKey: 'nav-selected', activePath: 'Areas/Reading.md' })

    fireEvent.click(linkOf('Inbox')!)

    expect(row('Reading').getAttribute('aria-selected')).toBe('true')
    expect(row('Reading').hasAttribute('data-active')).toBe(true)
    expect(row('Inbox').getAttribute('aria-selected')).toBe('false')
    expect(row('Inbox').hasAttribute('data-active')).toBe(false)
  })

  test("a folder note's path selects its folder row", () => {
    mount({ storageKey: 'nav-selected-folder', activePath: DEEP })

    expect(row('Wild Rift').getAttribute('aria-selected')).toBe('true')
  })

  test('opening a note or a folder note calls onNavigate', () => {
    const view = mount({ storageKey: 'nav-onnavigate', activePath: DEEP })

    fireEvent.click(linkOf('Inbox')!)
    fireEvent.click(linkOf('Wild Rift')!)

    expect(view.navigations()).toBe(2)
    expect(row('Wild Rift').getAttribute('aria-expanded')).toBe('true')
  })

  test('the chevron and a page-less folder row open and close without navigating', () => {
    const view = mount({ storageKey: 'nav-toggle' })

    clickChevron('Areas')
    expect(names()).toContain('Gaming')
    fireEvent.click(row('Gaming'))
    expect(names()).toContain('Wild Rift')
    clickChevron('Wild Rift')
    expect(names()).toContain('Runes')

    expect(view.navigations()).toBe(0)
  })

  test('expanded folders persist under storageKey and survive a remount', () => {
    const first = mount({ storageKey: 'nav-persist' })
    clickChevron('Areas')
    expect(stored('nav-persist')).toEqual(['Areas'])
    first.unmount()

    mount({ storageKey: 'nav-persist' })
    expect(row('Areas').getAttribute('aria-expanded')).toBe('true')
  })

  test('a stored list from before the rebuild is read as it is', () => {
    localStorage.setItem('nav-legacy', JSON.stringify(['Areas', 'Areas/Gaming']))
    mount({ storageKey: 'nav-legacy' })

    expect(names()).toContain('League of Legends')
  })

  test('a new activePath replaces the expanded folders with its ancestors', () => {
    localStorage.setItem('nav-replace', JSON.stringify(['Areas', 'Areas/Gaming']))
    mount({ storageKey: 'nav-replace', activePath: 'Areas/Reading.md' })

    expect(stored('nav-replace')).toEqual(['Areas'])
  })

  for (const [label, key, code] of [
    ['Enter', 'Enter', 'Enter'],
    ['Space', ' ', 'Space'],
  ] as const) {
    test(`${label} opens and closes a folder without a folder note`, async () => {
      const view = mount({ storageKey: `nav-key-${label}` })

      await press(row('Areas'), key, code)
      expect(row('Areas').getAttribute('aria-expanded')).toBe('true')
      expect(names()).toContain('Gaming')
      expect(stored(`nav-key-${label}`)).toEqual(['Areas'])

      await press(row('Areas'), key, code)
      expect(row('Areas').getAttribute('aria-expanded')).toBe('false')
      expect(view.navigations()).toBe(0)
    })
  }

  test('Enter on a note follows its link', async () => {
    const view = mount({ storageKey: 'nav-enter-note' })

    await press(row('Areas'), 'ArrowDown', 'ArrowDown')
    await press(row('Inbox'), 'Enter', 'Enter')

    expect(view.navigations()).toBe(1)
    expect(stored('nav-enter-note')).not.toContain('Inbox.md')
  })

  test('counts show on folder rows only when asked for', () => {
    const view = mount({ storageKey: 'nav-count-off' })
    expect(row('Areas').textContent).toBe('Areas')
    view.unmount()

    mount({ storageKey: 'nav-count-on', showCounts: true })
    expect(row('Areas').textContent).toBe('Areas4')
    expect(row('Inbox').textContent).toBe('Inbox')
  })

  test('the active row is scrolled into view', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    const scrolled: string[] = []
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.getAttribute('aria-label') ?? '')
    }
    try {
      mount({ storageKey: 'nav-scroll', activePath: 'Areas/Reading.md' })
      // A boolean, so a frame that has not drawn the row yet retries instead of failing at once.
      await waitFor(() => expect(scrolled.at(-1) === 'Reading').toBe(true))
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original)
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
  })

  describe('icon slot', () => {
    const renderIcon = (iconName: string) => <span data-testid={`icon-${iconName}`} />

    test('draws the consumer glyph for a node that has an Iconize name', () => {
      mount({ storageKey: 'nav-icon', index: buildIconIndex(), renderIcon })

      expect(row('Inbox').querySelector('[data-testid="icon-LiInbox"]')).not.toBeNull()
      expect(row('Areas').querySelector('[data-testid="icon-LiLightbulb"]')).not.toBeNull()
    })

    test('keeps the tree glyph when the renderer draws nothing for a name', () => {
      mount({ storageKey: 'nav-icon-unknown', index: buildIconIndex(), renderIcon: () => null })

      expect(row('Inbox').querySelector('svg')).not.toBeNull()
    })

    test('a folder holding only its folder note still reads as a folder', () => {
      const only = note('Solo/Solo.md', 'Solo')
      mount({ storageKey: 'nav-solo', index: buildIndex([only]) })

      expect(row('Solo').getAttribute('aria-expanded')).toBeNull()
      expect(row('Solo').querySelector('path')?.getAttribute('d')).toStartWith('M1.75 4.25')
    })
  })
})
