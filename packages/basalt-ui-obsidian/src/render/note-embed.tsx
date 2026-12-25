/**
 * `NoteEmbed` — draws `![[Note]]`, `![[Note#Heading]]` and `![[Note#^id]]`: a title link to the
 * embedded note, then the part of its body `sliceNote` cuts, rendered by the same Obsidian pipeline.
 *
 * An embed can hold embeds, so a context counts the way down: past `MAX_EMBED_DEPTH`, or for a note
 * already being drawn higher up (a cycle, a note embedding itself), only the title link is drawn.
 */
import { createContext, use, useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import { Markdown } from 'basalt-ui/content'

import { useVault } from '../context.js'
import { remarkFootnotePrefix } from '../core/remark/footnote-prefix.js'
import { sliceNote, stripComments } from '../core/slice.js'
import classes from './obsidian-components.module.css'
import { useObsidianMarkdown } from './use-obsidian-markdown.js'
import type { ObsidianMarkdownConfig, ObsidianMarkdownProps } from './use-obsidian-markdown.js'

/** How many embeds may enclose one another: the note's own embeds, and the embeds inside those. */
export const MAX_EMBED_DEPTH = 2

type EmbedTrail = {
  /** Embeds enclosing this point. */
  readonly depth: number
  /** The vault paths being drawn, outermost first. */
  readonly paths: readonly string[]
}

const EmbedTrailContext = createContext<EmbedTrail>({ depth: 0, paths: [] })

/** Marks `path` as the note being drawn, so an embed of it further down is refused. */
export function EmbedRoot({
  path,
  children,
}: {
  readonly path: string
  readonly children: ReactNode
}) {
  const value = useMemo<EmbedTrail>(() => ({ depth: 0, paths: [path] }), [path])
  return <EmbedTrailContext value={value}>{children}</EmbedTrailContext>
}

/** Whether an embed here may draw its content: false inside `NoEmbeds` and below `MAX_EMBED_DEPTH` nested embeds. */
export function useEmbedsDrawn(): boolean {
  return use(EmbedTrailContext).depth < MAX_EMBED_DEPTH
}

/** Draws every note embed under it as its title link only: a link preview shows text, not more embeds. */
export function NoEmbeds({ children }: { readonly children: ReactNode }) {
  const value = useMemo<EmbedTrail>(() => ({ depth: MAX_EMBED_DEPTH, paths: [] }), [])
  return <EmbedTrailContext value={value}>{children}</EmbedTrailContext>
}

export type NoteEmbedProps = {
  /** Vault path of the embedded note. */
  readonly path: string
  /** The `#heading` or `#^id` the embed names, without its `#`. */
  readonly anchor?: string | undefined
}

/** The Obsidian pipeline for a body drawn inside another (an embed, a link preview): footnote ids of its own. */
export function useNestedMarkdown(config: ObsidianMarkdownConfig): ObsidianMarkdownProps {
  const markdownProps = useObsidianMarkdown(config)
  const prefix = `nested${useId().replace(/[^A-Za-z0-9]/g, '')}`
  const remarkPlugins = useMemo<NonNullable<ObsidianMarkdownProps['remarkPlugins']>>(
    () => [...(markdownProps.remarkPlugins ?? []), [remarkFootnotePrefix, { prefix }]],
    [markdownProps.remarkPlugins, prefix],
  )
  return { ...markdownProps, remarkPlugins }
}

function EmbeddedBody({ path, markdown }: { readonly path: string; readonly markdown: string }) {
  const markdownProps = useNestedMarkdown({ path })
  return (
    // oxlint-disable-next-line basalt/untrusted-markdown -- the embedded body is the owner's own vault text, as in NoteView; no basalt-ui gap
    <Markdown {...markdownProps} contentTrust="trusted">
      {markdown}
    </Markdown>
  )
}

export function NoteEmbed({ path, anchor }: NoteEmbedProps) {
  const { index, hrefFor, renderLink } = useVault()
  const trail = use(EmbedTrailContext)
  const next = useMemo<EmbedTrail>(
    () => ({ depth: trail.depth + 1, paths: [...trail.paths, path] }),
    [trail, path],
  )
  const note = index.byPath.get(path)
  if (note === undefined) return null

  // A block id is an address, not a name: the title shows a heading but never a `^id`.
  const named = anchor !== undefined && anchor !== '' && !anchor.startsWith('^')
  const label = named ? `${note.title} > ${anchor}` : note.title
  const title = renderLink(hrefFor(note, anchor), label)
  const refused = trail.depth >= MAX_EMBED_DEPTH || trail.paths.includes(path)
  const slice = refused ? undefined : sliceNote(stripComments(note.body), anchor)

  return (
    <div
      data-embed="note"
      data-embed-path={path}
      {...(anchor !== undefined && anchor !== '' && { 'data-embed-anchor': anchor })}
      className={classes.embed}
    >
      <div className={classes.embedTitle}>{title}</div>
      {slice !== undefined && slice.trim() !== '' && (
        <div className={classes.embedBody}>
          <EmbedTrailContext value={next}>
            <EmbeddedBody path={path} markdown={slice} />
          </EmbedTrailContext>
        </div>
      )}
    </div>
  )
}
