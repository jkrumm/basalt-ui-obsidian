/**
 * The Obsidian constructs the parity test holds the reader to. Each `id` names one note in
 * `vault/` (`<id>.md`) that links or embeds `Target.md`. Obsidian's documented behaviour is the
 * oracle; the markup and expectations are the plan's.
 *
 * A construct marked `'failing'` is one whose check fails today. The test runs it under
 * `test.failing`: it passes while the check fails and turns red the day the reader gets the
 * construct right, which forces the row that fixes it to flip the status. A construct the reader
 * already gets right is marked `'pass'`.
 */
import { expect } from 'bun:test'
import { fireEvent, waitFor, within } from '@testing-library/react'
import type { VaultIndex } from '../../src/core/index.js'
import type { NoteViewProps } from '../../src/render/note-view.js'

export type ConstructView = {
  /** The construct's own note, drawn by `NoteView`. */
  readonly container: HTMLElement
  /** `Target.md`, drawn on its own, so a check can read the paragraph a block reference points at. */
  readonly target: HTMLElement
  readonly index: VaultIndex
}

export type Construct = {
  readonly id: string
  readonly status: 'pass' | 'failing'
  /** Extra `NoteView` props the construct needs. */
  readonly props?: Readonly<Partial<Omit<NoteViewProps, 'note'>>>
  readonly check: (view: ConstructView) => void | Promise<void>
}

/**
 * Whether `text` is drawn: an element holds it as its own text and sits under no `hidden` element.
 * It is drawn when it is in a `summary` (a closed `details` always draws its summary) or when no
 * closed `details` encloses it.
 */
function drawn(root: HTMLElement, text: string): boolean {
  return Array.from(root.querySelectorAll('*')).some(
    (el) =>
      Array.from(el.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').includes(text),
      ) &&
      el.closest('[hidden]') === null &&
      (el.closest('summary') !== null || el.closest('details:not([open])') === null),
  )
}

function findByOwnText(root: HTMLElement, selector: string, text: string): Element | undefined {
  return Array.from(root.querySelectorAll(selector)).find((el) => el.textContent?.trim() === text)
}

export const CONSTRUCTS: readonly Construct[] = [
  {
    id: 'callout',
    status: 'pass',
    check: ({ container }) => {
      const text = container.textContent ?? ''
      expect(text).toContain('Keep it short')
      expect(text).toContain('Callout body line.')
      expect(text).not.toContain('[!tip]')
    },
  },
  {
    id: 'callout-fold',
    status: 'pass',
    check: ({ container }) => {
      expect(drawn(container, 'Why closed?')).toBe(true)
      expect(drawn(container, 'Hidden answer')).toBe(false)
      fireEvent.click(within(container).getByText('Why closed?'))
      expect(drawn(container, 'Hidden answer')).toBe(true)
    },
  },
  {
    id: 'embed-note',
    status: 'pass',
    check: ({ container }) => {
      const embed = container.querySelector('[data-embed="note"]')
      expect(embed).toBeTruthy()
      expect(embed?.textContent).toContain('first text')
      expect(embed?.querySelector('a[href$="/Target"]')).toBeTruthy()
    },
  },
  {
    id: 'embed-heading',
    status: 'pass',
    check: ({ container }) => {
      const text = container.textContent ?? ''
      expect(text).toContain('second text')
      expect(text).not.toContain('first text')
    },
  },
  {
    id: 'embed-block',
    status: 'pass',
    check: ({ container }) => {
      const text = container.textContent ?? ''
      expect(text).toContain('block text')
      expect(text).not.toContain('first text')
      expect(text).not.toContain('^para')
    },
  },
  {
    id: 'block-ref',
    status: 'pass',
    check: ({ container, target }) => {
      expect(container.querySelector('a[href$="#^para"]')).toBeTruthy()
      const paragraph = target.querySelector('[id="^para"]')
      expect(paragraph).toBeTruthy()
      expect(paragraph?.textContent).toContain('block text')
      expect(target.textContent).not.toContain('^para')
    },
  },
  {
    id: 'math-inline',
    status: 'pass',
    check: async ({ container }) => {
      // temml loads lazily: the MathML lands a moment after the first draw.
      await waitFor(() => expect(container.querySelector('math')).toBeTruthy(), { timeout: 5000 })
      expect(container.textContent).not.toContain('$')
    },
  },
  {
    id: 'math-block',
    status: 'pass',
    check: async ({ container }) => {
      await waitFor(() => expect(container.querySelector('math')).toBeTruthy(), { timeout: 5000 })
      expect(container.querySelector('math')?.getAttribute('display')).toBe('block')
    },
  },
  {
    id: 'mermaid',
    status: 'pass',
    check: async ({ container }) => {
      // What `MermaidDiagram` draws once pele has rendered the source: a `role="img"` wrapper.
      await waitFor(
        () => expect(container.querySelector('[data-slot="mermaid"][role="img"]')).toBeTruthy(),
        { timeout: 5000 },
      )
    },
  },
  {
    id: 'footnote',
    status: 'pass',
    check: ({ container }) => {
      const ref = Array.from(container.querySelectorAll('a')).find((a) =>
        (a.getAttribute('href') ?? '').includes('fn'),
      )
      const href = ref?.getAttribute('href') ?? ''
      expect(href.startsWith('#')).toBe(true)
      expect(container.querySelector(href)?.textContent).toContain('the note')
    },
  },
  {
    id: 'task',
    status: 'pass',
    check: ({ container }) => {
      const labels = Array.from(container.querySelectorAll('[role="img"]')).map((el) =>
        el.getAttribute('aria-label'),
      )
      expect(labels).toEqual(['checked', 'unchecked'])
    },
  },
  {
    id: 'highlight',
    status: 'pass',
    check: ({ container }) => {
      expect(container.querySelector('mark')?.textContent).toBe('marked')
      expect(container.textContent).not.toContain('==')
    },
  },
  {
    id: 'comment',
    status: 'pass',
    check: ({ container }) => {
      const text = container.textContent ?? ''
      // "Visible text" guards the absence check against a note that never drew.
      expect(text).toContain('Visible text')
      expect(text).not.toContain('aside')
    },
  },
  {
    id: 'properties',
    status: 'pass',
    props: { showProperties: true },
    check: ({ container }) => {
      // `Facts` takes no attributes of its own, so the marker sits on the wrapper around its `dl`.
      const list = container.querySelector('[data-properties] dl')
      expect(list).toBeTruthy()
      for (const key of ['status', 'rating', 'related']) {
        expect(findByOwnText(list as HTMLElement, 'dt', key)).toBeTruthy()
      }
      const related = findByOwnText(list as HTMLElement, 'dt', 'related')
      expect(related?.nextElementSibling?.querySelector('a')).toBeTruthy()
    },
  },
  {
    id: 'tag-nested',
    status: 'pass',
    check: ({ container, index }) => {
      expect(container.querySelector('[data-tag]')?.textContent).toBe('#project/alpha')
      expect(index.tags.has('project/alpha')).toBe(true)
    },
  },
  {
    id: 'alias',
    status: 'pass',
    check: ({ container }) => {
      const link = Array.from(container.querySelectorAll('a')).find(
        (a) => a.textContent === 'Short',
      )
      expect(link).toBeTruthy()
      expect(link?.getAttribute('href')).toContain('Target')
    },
  },
  {
    id: 'image-size',
    status: 'pass',
    check: ({ container }) => {
      expect(container.querySelector('img[width="120"]')).toBeTruthy()
    },
  },
]
