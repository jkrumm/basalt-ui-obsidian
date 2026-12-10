/**
 * Backlinks — the "Linked mentions" panel (Obsidian's own term for its backlinks pane), grouped
 * by source note. `VaultIndex.backlinks` can carry more than one link from the same source (e.g.
 * two `[[Target|alias]]` occurrences in one note); entries are grouped by `from` first, and each
 * group shows the surrounding SENTENCE from the source note's own body around its first occurrence
 * — not the target page's own display text, which is what an earlier version of this component
 * showed (every group's alias line read as this page's own title, printed once per group).
 *
 * A host whose index carries no note bodies passes `given`: the entries and their context lines are
 * then the caller's, and neither `index.backlinks` nor any body is read.
 */
import { extractBacklinkContext } from '../core/backlink-context.js'
import type { VaultBacklink, VaultIndex } from '../core/index.js'
import { useVault } from '../context.js'
import classes from './backlinks.module.css'

/** One source note linking here, as computed by the caller. */
export type BacklinkEntry = {
  /** Vault-relative path of the linking note. */
  readonly from: string
  readonly context?: string
}

export type BacklinksProps = {
  readonly path: string
  readonly title?: string
  readonly className?: string
  /** Rendered one row per entry, in this order, instead of what the index knows about `path`. */
  readonly given?: readonly BacklinkEntry[]
}

/** Groups backlinks by their source note path, preserving first-seen order. */
function groupBySource(
  backlinks: readonly VaultBacklink[],
): ReadonlyMap<string, readonly VaultBacklink[]> {
  const groups = new Map<string, VaultBacklink[]>()
  for (const backlink of backlinks) {
    const group = groups.get(backlink.from)
    if (group === undefined) groups.set(backlink.from, [backlink])
    else group.push(backlink)
  }
  return groups
}

/** One entry per source note, its context cut from the first link's surroundings in its body. */
function indexEntries(index: VaultIndex, path: string): readonly BacklinkEntry[] {
  const groups = groupBySource(index.backlinks.get(path) ?? [])

  return [...groups].map(([from, links]) => {
    const source = index.byPath.get(from)
    // `groupBySource` never stores an empty array — the guard on `links[0]` is only here to
    // satisfy `noUncheckedIndexedAccess`, not because it can actually fire.
    const firstLink = links[0]
    const context =
      source !== undefined && firstLink !== undefined
        ? extractBacklinkContext(source.body, firstLink.link)
        : undefined

    return context === undefined ? { from } : { from, context }
  })
}

export function Backlinks({ path, title = 'Linked mentions', className, given }: BacklinksProps) {
  const { index, hrefFor, renderLink } = useVault()
  const entries = given ?? indexEntries(index, path)
  // Keyed by position too: `given` may name one source twice.
  const rows = entries.flatMap((entry, position) => {
    const source = index.byPath.get(entry.from)
    if (source === undefined) return []
    return [{ key: `${position}:${source.path}`, source, context: entry.context ?? source.title }]
  })

  if (rows.length === 0) return null

  return (
    <div {...(className !== undefined && { className })}>
      <p className={classes.heading}>{title}</p>
      <div className={classes.list}>
        {rows.map(({ key, source, context }) => (
          <div key={key}>
            {renderLink(hrefFor(source), <span className={classes.source}>{source.title}</span>)}
            <p className={classes.context}>{context}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
