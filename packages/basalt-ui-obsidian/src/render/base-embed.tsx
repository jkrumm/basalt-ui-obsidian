/**
 * `BaseEmbed` — a `.base` file's views as Obsidian shows them, read-only: a table or cards of the
 * notes the view's filters pick, its group headings and its count. Tabs pick among several views;
 * `![[x.base#View]]` starts on that one. What the base asks for and this reader cannot do is named
 * in place of the rows.
 */
import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { useFormat } from 'basalt-ui'
import { CardGrid, Facts } from 'basalt-ui/page'
import type { FactRow } from 'basalt-ui/page'
import { Alert } from 'basalt-ui/ui/alert'
import { Card } from 'basalt-ui/ui/card'
import { StaticTable } from 'basalt-ui/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from 'basalt-ui/ui/tabs'

import { useVault } from '../context.js'
import { BaseError, parseBase, runBaseView } from '../core/base.js'
import type { Base, BaseResult, BaseRow, BaseView } from '../core/base.js'
import classes from './base-embed.module.css'
import { propertyValue } from './property-value.js'

export type BaseEmbedProps = {
  /** Vault path of the `.base` file. */
  readonly path: string
  /** What `this.file` names: the embedding note, or the base file itself. Default: `path`. */
  readonly thisPath?: string
  /** The view to start on; default the first. */
  readonly view?: string | undefined
}

type Read<T> = { readonly value: T } | { readonly unread: string }

function read<T>(run: () => T): Read<T> {
  try {
    return { value: run() }
  } catch (error) {
    if (error instanceof BaseError) return { unread: error.message }
    throw error
  }
}

function Unread({ what }: { readonly what: string }) {
  return (
    <Alert tone="warn" title="This base cannot be shown">
      The reader does not read {what}.
    </Alert>
  )
}

/** A cell's content; `file.name` is the link to the note. */
function useCell() {
  const { hrefFor, renderLink, resolveWikilink } = useVault()
  const format = useFormat()
  return (column: string, value: unknown, { note }: BaseRow): ReactNode => {
    if (column === 'file.name') return renderLink(hrefFor(note), note.basename)
    return propertyValue(value, note.path, {
      renderLink,
      resolveWikilink,
      dateTime: format.dateTime,
    })
  }
}

type RowsProps = { readonly result: BaseResult; readonly rows: readonly BaseRow[] }

function TableRows({ result, rows }: RowsProps) {
  const cell = useCell()
  return (
    <StaticTable
      head={result.columns.map((column) => column.label)}
      rows={rows.map((row) =>
        result.columns.map((column, i) => cell(column.id, row.cells[i], row)),
      )}
    />
  )
}

function CardRows({ result, rows }: RowsProps) {
  const cell = useCell()
  const { hrefFor, renderLink } = useVault()
  return (
    <CardGrid min="narrow">
      {rows.map((row) => {
        const facts: FactRow[] = []
        for (const [i, column] of result.columns.entries()) {
          if (column.id === 'file.name') continue
          const value = cell(column.id, row.cells[i], row)
          if (value !== undefined) facts.push({ label: column.label, value })
        }
        return (
          <Card key={row.note.path}>
            <div className={classes.cardTitle}>
              {renderLink(hrefFor(row.note), row.note.basename)}
            </div>
            {facts.length > 0 && <Facts rows={facts} />}
          </Card>
        )
      })}
    </CardGrid>
  )
}

type ViewProps = { readonly base: Base; readonly view: BaseView; readonly thisPath: string }

function ViewBody({ base, view, thisPath }: ViewProps) {
  const { index } = useVault()
  const ran = useMemo(
    () => read(() => runBaseView(base, view, index, thisPath)),
    [base, view, index, thisPath],
  )
  if ('unread' in ran) return <Unread what={ran.unread} />
  const result = ran.value
  const Rows = view.type === 'cards' ? CardRows : TableRows
  return (
    <>
      <p className={classes.count}>
        {result.count === 1 ? '1 note' : `${result.count} notes`}
        {result.omitted === 1 && ', 1 other file not shown'}
        {result.omitted > 1 && `, ${result.omitted} other files not shown`}
      </p>
      {result.count > 0 &&
        result.groups.map((group) => (
          <div key={group.label ?? ''} className={classes.group}>
            {group.label !== undefined && (
              <div className={classes.groupTitle}>{group.label === '' ? 'None' : group.label}</div>
            )}
            <Rows result={result} rows={group.rows} />
          </div>
        ))}
    </>
  )
}

export function BaseEmbed({ path, thisPath = path, view }: BaseEmbedProps) {
  const { index } = useVault()
  const source = index.bases.get(path)
  const parsed = useMemo(
    () => (source === undefined ? undefined : read(() => parseBase(source))),
    [source],
  )
  if (parsed === undefined) return <Unread what={`${path}, which is not in the vault`} />
  if ('unread' in parsed) return <Unread what={parsed.unread} />

  const base = parsed.value
  const wanted = view?.toLowerCase()
  const first = base.views.find((v) => v.name.toLowerCase() === wanted) ?? base.views[0]
  if (first === undefined) return null

  return (
    <div data-embed="base" data-embed-path={path} className={classes.base}>
      {base.views.length === 1 ? (
        <ViewBody base={base} view={first} thisPath={thisPath} />
      ) : (
        <Tabs key={`${path}#${first.name}`} defaultValue={first.name} size="sm">
          <TabsList>
            {base.views.map((v) => (
              <TabsTrigger key={v.name} value={v.name}>
                {v.name}
              </TabsTrigger>
            ))}
          </TabsList>
          {base.views.map((v) => (
            <TabsContent key={v.name} value={v.name}>
              <ViewBody base={base} view={v} thisPath={thisPath} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  )
}
