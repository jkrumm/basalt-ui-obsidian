/**
 * `NoteProperties` — a note's frontmatter as a `Facts` list: every key but the ones the page
 * already shows (`title`, `description`, `date`) or the reader draws elsewhere (`tags`, `aliases`).
 * A scalar is text, a list is its entries joined by commas, a `[[wikilink]]` is a link; an object, a
 * null and an empty value are skipped. Opt in with `NoteView`'s `showProperties`.
 */
import { useFormat } from 'basalt-ui'
import { Facts } from 'basalt-ui/page'
import type { FactRow } from 'basalt-ui/page'

import { useVault } from '../context.js'
import type { VaultNote } from '../core/index.js'
import classes from './obsidian-components.module.css'
import { propertyValue } from './property-value.js'

/** Frontmatter keys the page already draws, or draws somewhere else. */
const HIDDEN_KEYS: ReadonlySet<string> = new Set([
  'title',
  'description',
  'date',
  'tags',
  'aliases',
])

export function NoteProperties({ note }: { readonly note: VaultNote }) {
  const { resolveWikilink, renderLink } = useVault()
  const format = useFormat()
  const vault = { resolveWikilink, renderLink, dateTime: format.dateTime }
  const rows: FactRow[] = []
  for (const [key, value] of Object.entries(note.frontmatter)) {
    if (HIDDEN_KEYS.has(key)) continue
    const shown = propertyValue(value, note.path, vault)
    if (shown !== undefined) rows.push({ label: key, value: shown })
  }
  if (rows.length === 0) return null

  return (
    <div data-properties="" className={classes.properties}>
      <Facts rows={rows} />
    </div>
  )
}
