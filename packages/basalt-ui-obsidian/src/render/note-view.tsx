/**
 * `NoteView` — renders one `VaultNote`: basalt-ui's `<ArticleLayout>` (title/description/date meta,
 * TOC on by default) wrapping `<Markdown contentTrust="trusted">` fed by `useObsidianMarkdown`. Pure
 * composition — no new visual vocabulary, everything visual stays basalt-ui's.
 *
 * `trusted` is deliberate and the only trusted site in this package: the body is the reader's own
 * vault (text the owner authored), and the custom `data-*` markers the Obsidian remark plugins write
 * have to survive the sanitizer, whose allow-list covers them only on the trusted tier.
 */
import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { Markdown } from 'basalt-ui/content'
import { ArticleLayout } from 'basalt-ui/page'
import type { VaultNote } from '../core/index.js'
import { stripComments } from '../core/slice.js'

import { EmbedRoot } from './note-embed.js'
import { NoteProperties } from './note-properties.js'
import classes from './obsidian-components.module.css'
import { useObsidianMarkdown } from './use-obsidian-markdown.js'

/**
 * Pins this reader's measure (`ArticleLayout`/`Prose` both read the ONE `--basalt-measure` token).
 * Chosen against basalt's 72ch default (54ch from basalt-ui 3.21.0 to 3.29.0, where this pin widened
 * the column; 72ch again since 3.30.0, where it narrows it). Canvas-measured on three vault paragraphs at 16px: 72ch renders 82–86
 * characters per line (`ch` tracks the `0` glyph's advance width, not the font's real average
 * character width), past the 60–75ch comfortable range. 68ch brings it back and — since the
 * grid column shrinks with it — frees the horizontal room the layout otherwise wasted.
 */
const PROSE_MEASURE_STYLE = { '--basalt-measure': '68ch' } as CSSProperties

type ArticleLayoutMeta = NonNullable<ComponentProps<typeof ArticleLayout>['meta']>

export type NoteViewProps = {
  readonly note: VaultNote
  /** Sticky scroll-spy TOC rail. Default `true` (via `ArticleLayout`'s own default). */
  readonly toc?: boolean
  /** Scroll-driven top progress bar. Default `false` (via `ArticleLayout`'s own default). */
  readonly readingProgress?: boolean
  /**
   * Drawn under the title block, above the body — tag chips, a folded properties block, anything
   * the host knows about the note that the vault index does not. `ArticleLayout` has no slot of its
   * own there, so it is the first block of the article column: it sits in the TOC's scroll-spy
   * region and takes the body's measure.
   */
  readonly header?: ReactNode
  /**
   * Drawn after the article, in its column: what the host says about the note once it is read
   * (backlinks, history, a local graph). Outside the prose styles and the table of contents.
   */
  readonly footer?: ReactNode
  /**
   * Draw the note's frontmatter as a list of properties under the title, above `header`: every key
   * but `title`, `description`, `date`, `tags` and `aliases`. Default `false`, so a page that draws
   * its own properties is unchanged.
   */
  readonly showProperties?: boolean
}

/** `frontmatter.date` may already be a native `Date` — the `yaml` parser resolves ISO date
 * scalars that way — so this normalizes both shapes to the ISO string `ArticleLayoutMeta.date`
 * wants. */
function frontmatterDate(frontmatter: VaultNote['frontmatter']): string | undefined {
  const raw = frontmatter['date']
  if (typeof raw === 'string') return raw
  if (raw instanceof Date) return raw.toISOString()
  return undefined
}

function noteMeta(note: VaultNote): ArticleLayoutMeta {
  const description = note.frontmatter['description']
  const date = frontmatterDate(note.frontmatter)
  return {
    title: note.title,
    ...(typeof description === 'string' && { description }),
    ...(date !== undefined && { date }),
  }
}

/** A leading Markdown inline image (`![alt](src)`), matched so it can be stripped from a heading's
 * text before comparing it to the note title — some notes prefix the H1 with an inline icon. */
const LEADING_IMAGE_RE = /^!\[[^\]]*\]\([^)]*\)\s*/

/** A body's leading ATX H1 line (`# …`), captured up to (excluding) its trailing newline. Only
 * matches at the very start of the string — a later `#`-heading mid-document is untouched, and
 * `## ` (or deeper) never matches since the space is required immediately after the single `#`. */
const LEADING_H1_RE = /^# +([^\n]*)\n?/

/** Trim, collapse internal whitespace, and lowercase — the same normalization on both sides of the
 * title comparison, so trivial formatting differences (extra spaces, case) don't defeat the match. */
function normalizeHeadingText(raw: string): string {
  return raw.replace(LEADING_IMAGE_RE, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * `ArticleLayout` already renders `note.title` once, in its own meta header — when the body's own
 * first line is an identical H1 (optionally led by an inline icon image), Markdown would render it
 * a second time. Strips exactly that leading heading line (plus one following blank line) when its
 * normalized text matches the note title; otherwise returns `body` untouched, including when the
 * body opens with a DIFFERENT heading (H1 or otherwise) that isn't a duplicate.
 */
function stripDuplicateLeadingHeading(body: string, title: string): string {
  const withoutLeadingBlankLines = body.replace(/^\s*\n+/, '')
  const match = LEADING_H1_RE.exec(withoutLeadingBlankLines)
  if (match === null) return body
  const headingText = normalizeHeadingText(match[1] ?? '')
  if (headingText !== normalizeHeadingText(title)) return body
  return withoutLeadingBlankLines.slice(match[0].length).replace(/^\s*\n+/, '')
}

export function NoteView({
  note,
  toc,
  readingProgress,
  header,
  footer,
  showProperties = false,
}: NoteViewProps) {
  const markdownProps = useObsidianMarkdown({ path: note.path })
  const body = stripDuplicateLeadingHeading(stripComments(note.body), note.title)

  return (
    <div style={PROSE_MEASURE_STYLE}>
      <ArticleLayout
        meta={noteMeta(note)}
        {...(toc !== undefined && { toc })}
        {...(readingProgress !== undefined && { readingProgress })}
      >
        {showProperties && <NoteProperties note={note} />}
        {header !== undefined && header !== null && header !== false && (
          <div className={classes.header}>{header}</div>
        )}
        {/* Keyed by path: another note's body is a new tree, so no callout or fold stays open from this one. */}
        <div key={note.path} className={classes.body}>
          <EmbedRoot path={note.path}>
            {/* oxlint-disable-next-line basalt/untrusted-markdown -- the body is the owner's own vault text, not model output; the Obsidian markers must survive the sanitizer (trusted tier); no basalt-ui gap */}
            <Markdown {...markdownProps} contentTrust="trusted">
              {body}
            </Markdown>
          </EmbedRoot>
        </div>
      </ArticleLayout>
      {footer !== undefined && footer !== null && footer !== false && (
        <div className={classes.footer}>
          <div className={classes.footerGrid} data-toc={toc === false ? undefined : ''}>
            <div className={classes.footerColumn}>{footer}</div>
          </div>
        </div>
      )}
    </div>
  )
}
