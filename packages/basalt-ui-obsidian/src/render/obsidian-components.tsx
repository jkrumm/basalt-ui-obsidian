/**
 * `basalt-ui` `<Markdown>` component overrides for the Obsidian-flavored element shapes
 * `useObsidianMarkdown` feeds it: a (possibly folded) callout blockquote, an internal wikilink, a
 * sized image, table cells, GFM task-list items/checkboxes, and a Dataview fence. Each override
 * reads the hast attributes `obsidian-vault-core`'s remark plugins wrote (via `ExtraProps.node` for
 * the custom `data-*` markers — react-markdown does not otherwise surface them as props) — or, for
 * the plain GFM shapes (task lists, table cells), the standard hast properties react-markdown
 * already exposes — and falls through to basalt's own default element behaviour when no marker
 * applies, so an ordinary blockquote/link/image/list in the same note renders exactly as basalt
 * would render it unstyled.
 */
import type { JSX, ReactNode } from 'react'
// oxlint-disable-next-line basalt/import-boundary -- type-only: `ExtraProps` types the hast `node` prop of a `Markdown` component override; basalt-ui/content exports no equivalent
import type { ExtraProps } from 'react-markdown'
import type { FenceRenderers } from 'basalt-ui/content'
import { Callout } from 'basalt-ui/page'

import type { VaultLinkRenderer } from '../context.js'
import classes from './obsidian-components.module.css'

type BlockquoteProps = JSX.IntrinsicElements['blockquote'] & ExtraProps
type LinkProps = JSX.IntrinsicElements['a'] & ExtraProps
type ImgProps = JSX.IntrinsicElements['img'] & ExtraProps
type TableCellProps = JSX.IntrinsicElements['td'] & ExtraProps
type TableHeaderCellProps = JSX.IntrinsicElements['th'] & ExtraProps
type ListItemProps = JSX.IntrinsicElements['li'] & ExtraProps
type CheckboxProps = JSX.IntrinsicElements['input'] & ExtraProps

/** A hard cap under which `remarkObsidianImageSize`'s width hint means "inline icon" rather than
 * "a real embedded image" — the vault's own inline icons run 28–56px; this floor gives real
 * headroom above that measured range while still excluding ordinary embeds. */
const INLINE_ICON_MAX_WIDTH = 64

/** The callout kinds `remarkObsidianCallout` emits — the same strings as `Callout`'s `tone`. */
type CalloutKind = 'info' | 'good' | 'warn' | 'bad'

const CALLOUT_KINDS: readonly CalloutKind[] = ['info', 'good', 'warn', 'bad']

function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === 'string' && (CALLOUT_KINDS as readonly string[]).includes(value)
}

type CalloutFold = 'open' | 'closed'

function isCalloutFold(value: unknown): value is CalloutFold {
  return value === 'open' || value === 'closed'
}

/** `[!type]` with no same-line title leaves nothing for a folded callout's `<summary>` to show —
 * title-cases the raw Obsidian type keyword (`info`, `warning`, …) as the fallback. */
function fallbackFoldTitle(rawType: unknown): string {
  const text = typeof rawType === 'string' && rawType !== '' ? rawType : 'note'
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * A folded callout (`[!info]-`/`[!info]+`) — basalt-ui's `Callout` has no collapse support of its
 * own, so the `<details>`/`<summary>` wrapper lives here, AROUND `Callout` rather than inside it:
 * nesting `<details>` inside `Callout`'s body would still need a title somewhere, and passing
 * `title` to `Callout` here (in addition to the `<summary>` text) would render it twice. Native
 * `<details>` needs no open/closed state of its own — `open={fold === 'open'}` sets the initial
 * DOM state and the browser owns every toggle after that.
 */
function ObsidianFoldedCallout({
  kind,
  title,
  rawType,
  fold,
  children,
}: {
  readonly kind: CalloutKind
  readonly title: string | undefined
  readonly rawType: unknown
  readonly fold: CalloutFold
  readonly children: ReactNode
}) {
  return (
    // oxlint-disable-next-line basalt/primitive-bypass -- native `details` keeps the fold state in the DOM and works in find-in-page; Collapsible would add state and animation a read-only reader does not need
    <details className={classes.foldRoot} open={fold === 'open'}>
      <summary className={classes.foldSummary} data-tone={kind}>
        {title ?? fallbackFoldTitle(rawType)}
      </summary>
      <Callout tone={kind}>{children}</Callout>
    </details>
  )
}

/**
 * `blockquote` — `remarkObsidianCallout` marks a callout blockquote's hast node with
 * `dataCalloutKind` (plus optional `dataCalloutTitle`/`dataCalloutFold`). Anything else is a
 * plain quote and falls through to a bare `<blockquote>`, matching basalt's own default for the
 * non-alert case. A fold marker (`dataCalloutFold`) routes to `ObsidianFoldedCallout`; its
 * absence keeps the plain, always-expanded `Callout` this override already rendered.
 */
export function ObsidianBlockquote({ node, children }: BlockquoteProps) {
  const kind = node?.properties?.['dataCalloutKind']
  if (!isCalloutKind(kind)) return <blockquote>{children}</blockquote>

  const titleProp = node?.properties?.['dataCalloutTitle']
  const title = typeof titleProp === 'string' ? titleProp : undefined
  const fold = node?.properties?.['dataCalloutFold']

  if (isCalloutFold(fold)) {
    return (
      <ObsidianFoldedCallout
        kind={kind}
        title={title}
        rawType={node?.properties?.['dataCallout']}
        fold={fold}
      >
        {children}
      </ObsidianFoldedCallout>
    )
  }

  return (
    <Callout tone={kind} {...(title !== undefined && { title })}>
      {children}
    </Callout>
  )
}

/**
 * `img` — `remarkObsidianImageSize` emits `width`/`height` as ordinary hast properties (already
 * exposed as the standard `width`/`height` props, no `node` digging needed). A missing/empty `src`
 * (a refused URL) skips the element and shows a non-empty `alt` as plain text, as basalt's default
 * has since 2.0. `loading="lazy"` is kept, also matching basalt.
 * `decoding="async"` is added unconditionally — off the main thread either way, never a downside.
 *
 * Sizing also decides how the image sits relative to surrounding text: an icon-sized embed
 * (`INLINE_ICON_MAX_WIDTH` floor — the vault's own inline icons measure 28–56px, always via this
 * same width hint) gets `vertical-align: middle` plus a small trailing gap, so it sits on the text
 * baseline instead of the awkward default gap under an inline replaced element. Anything else
 * (unsized, or a genuinely large embed) renders `display: block` — a standalone image alone in its
 * own paragraph reads as a block, not as inline content vertical-align has nothing to align against.
 *
 * A WIDTH-ONLY size hint (`![|56]`, no `x`-height) gives no true aspect ratio to reserve — modern
 * browsers already derive an implicit `aspect-ratio` from `width`+`height` HTML attributes when
 * BOTH are present, so that case needs nothing extra here. Width-only is different: the vault's own
 * width-only images are square icons in practice (verified against the target vault), so a 1:1 CSS
 * `aspect-ratio` reserves the right amount of layout space without guessing a wrong pixel height —
 * `object-fit: contain` alongside it means a width-only embed that turns out NOT to be square
 * letterboxes inside that reserved box instead of stretching to fill it.
 */
export function ObsidianImage({ src, alt, width, height }: ImgProps) {
  if (typeof src !== 'string' || src === '') return alt ? <span>{alt}</span> : null
  const numericWidth = typeof width === 'number' ? width : Number(width)
  const isInlineIcon =
    Number.isFinite(numericWidth) && numericWidth > 0 && numericWidth <= INLINE_ICON_MAX_WIDTH
  const isWidthOnly = width !== undefined && height === undefined

  const className = [
    isInlineIcon ? classes.imgInline : classes.imgBlock,
    isWidthOnly && classes.imgSquare,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <img
      src={src}
      alt={alt ?? ''}
      loading="lazy"
      decoding="async"
      className={className}
      data-embed={isInlineIcon ? 'inline' : 'block'}
      {...(width !== undefined && { width })}
      {...(height !== undefined && { height })}
    />
  )
}

/**
 * `td`/`th` — basalt's own `Markdown` doesn't override table cells at all, so they inherit
 * `overflow-wrap: anywhere` from `Prose`'s root (correct for prose body text, wrong for a narrow
 * label column: measured on a Wild Rift note's item-choice table, "Second"/"Boots"/"Fourth" wrapped
 * mid-word as "Seco nd"/"Boot s"/"Fourt h"). Restore normal word-boundary wrapping for cells
 * specifically — basalt's own `table { display: block; overflow-x: auto }` already gives a wide
 * table its own horizontal scroll instead of crushing columns or scrolling the article, so nothing
 * else about table layout needs to change.
 *
 * `classes.cell`/`classes.headerCell` carry that wrapping reset plus a narrow-column font-size bump
 * (13.5px/11px desktop-density numerals read too small as the READING size on a 393px screen).
 */
export function ObsidianTableCell({ node: _node, className, ...rest }: TableCellProps) {
  const mergedClassName = [classes.cell, className].filter(Boolean).join(' ')
  return <td className={mergedClassName} {...rest} />
}

export function ObsidianTableHeaderCell({ node: _node, className, ...rest }: TableHeaderCellProps) {
  const mergedClassName = [classes.headerCell, className].filter(Boolean).join(' ')
  return <th className={mergedClassName} {...rest} />
}

/**
 * `li` — GFM task-list items (`- [ ] …`/`- [x] …`) come out of `mdast-util-to-hast` with
 * `className="task-list-item"` (the `github-markdown-css` convention it borrows to hide the
 * bullet) plus a leading `<input type="checkbox" disabled>` — the class is a standard hast/React
 * prop already, no `node` digging needed. `list-style` only resets for THAT item; an ordinary `li`
 * in the same list (or a different list entirely) is untouched.
 */
export function ObsidianListItem({ node: _node, className, ...rest }: ListItemProps) {
  const isTaskItem =
    typeof className === 'string' && className.split(' ').includes('task-list-item')
  const mergedClassName = [className, isTaskItem && classes.taskItem].filter(Boolean).join(' ')
  return (
    <li
      {...(mergedClassName !== '' && { className: mergedClassName })}
      {...(isTaskItem && { 'data-task': '' })}
      {...rest}
    />
  )
}

function TaskCheckboxGlyph({ checked }: { readonly checked: boolean }) {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="4" strokeWidth={2} />
      {checked && (
        <path d="M7 12.5l3 3l7-7" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  )
}

/**
 * `input` — the ONE input shape this markdown pipeline ever produces is a task-list checkbox
 * (`mdast-util-to-hast` always marks it `disabled`, so it was already inert — just OS-chrome-styled
 * to look otherwise). Swapped for a non-interactive glyph rather than a restyled `<input
 * disabled>`: a disabled native control still renders with `appearance: auto` unless every browser
 * default is fought individually, and this is a read-only reader — nothing here should look
 * tappable. `role="img"` + `aria-label` keeps the checked/unchecked state announced to assistive
 * tech (same pattern basalt's own `MermaidDiagram` uses for a decorative-but-meaningful SVG).
 * A non-checkbox `<input>` never reaches this pipeline, but falls through to a plain one regardless.
 */
export function ObsidianTaskCheckbox({ type, node: _node, ...rest }: CheckboxProps) {
  // This renders markdown-authored HTML, not app chrome: the node comes from the vault's own
  // source, so there is no control to swap in and no props seam to thread one through.
  // oxlint-disable-next-line basalt/primitive-bypass -- unreachable fallback for markdown-authored HTML; see the comment above
  if (type !== 'checkbox') return <input type={type} {...rest} />

  const isChecked = rest.checked === true
  return (
    <span
      role="img"
      aria-label={isChecked ? 'checked' : 'unchecked'}
      className={classes.taskCheckbox}
      data-checked={isChecked || undefined}
    >
      <TaskCheckboxGlyph checked={isChecked} />
    </span>
  )
}

/**
 * `dataview`/`dataviewjs` fence renderer — this is a READER, not Obsidian: a Dataview query can't
 * run here, so it renders as a labelled, visibly inert block instead of pretending to be runnable
 * code (the default `CodeBlock` fallback offers a copy button for a query that can't be pasted
 * anywhere useful, and tags it with no language at all since `dataview` isn't a real Shiki grammar).
 */
function ObsidianDataviewFence({ code }: { readonly code: string }) {
  return (
    <div className={classes.dataview}>
      <p className={classes.dataviewCaption}>Dataview query (not evaluated)</p>
      <pre className={classes.dataviewCode}>{code}</pre>
    </div>
  )
}

const dataviewFenceRenderer: FenceRenderers[string] = ({ code }) => (
  <ObsidianDataviewFence code={code} />
)

export const OBSIDIAN_FENCE_RENDERERS: FenceRenderers = {
  dataview: dataviewFenceRenderer,
  dataviewjs: dataviewFenceRenderer,
}

/**
 * `a` — factory closing over `renderLink` (from `useVault()`), so it has to be built inside
 * `useObsidianMarkdown` rather than exported as a bare component. An internal link carries
 * `dataWikilink` (set by `remarkObsidianWikilink`) and renders through the vault's `renderLink`;
 * anything else keeps basalt's own external-link handling verbatim, `rest` included — see the
 * comment above basalt's `LinkRenderer` in `markdown.tsx` for why dropping `rest` breaks GFM
 * footnote back-links.
 */
export function createObsidianLinkComponent(renderLink: VaultLinkRenderer) {
  return function ObsidianLink({ href, children, node, ...rest }: LinkProps) {
    if (href === undefined) return <span {...rest}>{children}</span>

    const isWikilink = node?.properties?.['dataWikilink'] !== undefined
    if (isWikilink) return renderLink(href, children)

    const external = href.startsWith('http://') || href.startsWith('https://')
    return (
      <a href={href} {...rest} {...(external && { target: '_blank', rel: 'noreferrer noopener' })}>
        {children}
      </a>
    )
  }
}
