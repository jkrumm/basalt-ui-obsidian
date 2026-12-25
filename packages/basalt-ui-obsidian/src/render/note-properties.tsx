/**
 * `NoteProperties` — a note's frontmatter as a `Facts` list: every key but the ones the page
 * already shows (`title`, `description`, `date`) or the reader draws elsewhere (`tags`, `aliases`).
 * A scalar is text, a list is its entries joined by commas, a `[[wikilink]]` is a link; an object, a
 * null and an empty value are skipped. Opt in with `NoteView`'s `showProperties`.
 */
import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { Facts } from 'basalt-ui/page'
import type { FactRow } from 'basalt-ui/page'

import { useVault } from '../context.js'
import type { VaultContextValue } from '../context.js'
import type { VaultNote } from '../core/index.js'
import { anchorOf } from '../core/links.js'
import classes from './obsidian-components.module.css'

/** Frontmatter keys the page already draws, or draws somewhere else. */
const HIDDEN_KEYS: ReadonlySet<string> = new Set([
  'title',
  'description',
  'date',
  'tags',
  'aliases',
])

const WIKILINK_SPLIT_RE = /(\[\[[^[\]]+\]\])/
const WIKILINK_PARTS_RE = /^\[\[([^[\]|#]*)(#[^[\]|]*)?(\|[^[\]]*)?\]\]$/

type Vault = Pick<VaultContextValue, 'resolveWikilink' | 'renderLink'>

function wikilink(text: string, fromPath: string, vault: Vault): ReactNode {
  const parts = WIKILINK_PARTS_RE.exec(text)
  if (parts === null) return text
  const target = (parts[1] ?? '').trim()
  const anchor = anchorOf(parts[2])
  const alias = parts[3]?.slice(1).trim()
  const ownName = target === '' ? (anchor ?? '') : target.slice(target.lastIndexOf('/') + 1)
  const label = alias !== undefined && alias !== '' ? alias : ownName
  const href = vault.resolveWikilink(target, fromPath, anchor === '' ? undefined : anchor)
  return href === undefined ? label : vault.renderLink(href, label)
}

function text(value: string, fromPath: string, vault: Vault): ReactNode {
  const pieces = value.split(WIKILINK_SPLIT_RE).filter((piece) => piece !== '')
  return pieces.map((piece, index) => (
    <Fragment key={index}>
      {piece.startsWith('[[') ? wikilink(piece, fromPath, vault) : piece}
    </Fragment>
  ))
}

function dateText(date: Date): string {
  const iso = date.toISOString()
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso
}

/** One entry's text, or `undefined` for a value the list does not show. YAML reads an unquoted
 * `[[Note]]` as a list holding a list holding "Note": that is the wikilink it was written as. */
function scalar(value: unknown, fromPath: string, vault: Vault): ReactNode | undefined {
  if (typeof value === 'string')
    return value.trim() === '' ? undefined : text(value, fromPath, vault)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return dateText(value)
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') {
    return text(`[[${value[0]}]]`, fromPath, vault)
  }
  return undefined
}

function propertyValue(value: unknown, fromPath: string, vault: Vault): ReactNode | undefined {
  if (!Array.isArray(value) || (value.length === 1 && Array.isArray(value[0]))) {
    return scalar(Array.isArray(value) ? value[0] : value, fromPath, vault)
  }
  const entries = value
    .map((entry): ReactNode | undefined => scalar(entry, fromPath, vault))
    .filter((entry): entry is ReactNode => entry !== undefined)
  if (entries.length === 0) return undefined
  return entries.map((entry, index) => (
    <Fragment key={index}>
      {index > 0 && ', '}
      {entry}
    </Fragment>
  ))
}

export function NoteProperties({ note }: { readonly note: VaultNote }) {
  const { resolveWikilink, renderLink } = useVault()
  const vault: Vault = { resolveWikilink, renderLink }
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
