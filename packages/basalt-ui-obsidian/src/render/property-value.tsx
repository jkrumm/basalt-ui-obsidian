/**
 * A frontmatter value as text and links, for the properties list and a base's cells: a scalar is
 * text, a list is its entries joined by commas, a `[[wikilink]]` is a link; an object, a null and an
 * empty value are nothing.
 */
import { Fragment } from 'react'
import type { ReactNode } from 'react'
import type { Format } from 'basalt-ui'

import type { VaultContextValue } from '../context.js'
import { anchorOf } from '../core/links.js'

const WIKILINK_SPLIT_RE = /(\[\[[^[\]]+\]\])/
const WIKILINK_PARTS_RE = /^\[\[([^[\]|#]*)(#[^[\]|]*)?(\|[^[\]]*)?\]\]$/

type Vault = Pick<VaultContextValue, 'resolveWikilink' | 'renderLink'> & {
  /** The host's format for a moment, such as a file's `mtime`. */
  readonly dateTime: Format['dateTime']
}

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

/** One entry's text, or `undefined` for a value the list does not show. YAML reads an unquoted
 * `[[Note]]` as a list holding a list holding "Note": that is the wikilink it was written as. */
function scalar(value: unknown, fromPath: string, vault: Vault): ReactNode | undefined {
  if (typeof value === 'string')
    return value.trim() === '' ? undefined : text(value, fromPath, vault)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return vault.dateTime(value)
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') {
    return text(`[[${value[0]}]]`, fromPath, vault)
  }
  return undefined
}

export function propertyValue(
  value: unknown,
  fromPath: string,
  vault: Vault,
): ReactNode | undefined {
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
