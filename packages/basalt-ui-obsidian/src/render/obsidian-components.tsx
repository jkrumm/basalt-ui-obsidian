/**
 * `basalt-ui` `<Markdown>` component overrides for the Obsidian-flavored element shapes
 * `useObsidianMarkdown` feeds it: a (possibly folded) callout blockquote, an internal wikilink, a
 * sized image, table cells, GFM task-list items/checkboxes, and a Dataview fence. Each override
 * reads the hast attributes `basalt-ui-obsidian/core`'s remark plugins wrote (via `ExtraProps.node` for
 * the custom `data-*` markers — react-markdown does not otherwise surface them as props) — or, for
 * the plain GFM shapes (task lists, table cells), the standard hast properties react-markdown
 * already exposes — and falls through to basalt's own default element behaviour when no marker
 * applies, so an ordinary blockquote/link/image/list in the same note renders exactly as basalt
 * would render it unstyled.
 */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { ExtraProps, FenceRenderers } from 'basalt-ui/content'
import { Callout } from 'basalt-ui/page'

import type {
  VaultContextValue,
  VaultEmbed,
  VaultEmbedRenderer,
  VaultImageFetcher,
  VaultLinkPreview,
  VaultLinkRenderer,
} from '../context.js'
import { BaseEmbed } from './base-embed.js'
import { LinkPreview } from './link-preview.js'
import { MathView } from './math-view.js'
import { NoteEmbed, useEmbedsDrawn } from './note-embed.js'
import classes from './obsidian-components.module.css'

type BlockquoteProps = JSX.IntrinsicElements['blockquote'] & ExtraProps
type LinkProps = JSX.IntrinsicElements['a'] & ExtraProps
type ImgProps = JSX.IntrinsicElements['img'] & ExtraProps
type TableCellProps = JSX.IntrinsicElements['td'] & ExtraProps
type TableHeaderCellProps = JSX.IntrinsicElements['th'] & ExtraProps
type ListItemProps = JSX.IntrinsicElements['li'] & ExtraProps
type CheckboxProps = JSX.IntrinsicElements['input'] & ExtraProps
type SpanProps = JSX.IntrinsicElements['span'] & ExtraProps
type DivProps = JSX.IntrinsicElements['div'] & ExtraProps

/** The TeX `remarkObsidianMath` left as the one text child of a math node. */
function mathSource(node: ExtraProps['node']): string {
  const [first] = node?.children ?? []
  return first?.type === 'text' ? first.value : ''
}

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

/** `[!type]` with no same-line title: a folded callout shows the title-cased Obsidian type keyword
 * (`tip`, `warning`, …), which names the callout better than `Callout`'s own tone word. */
function fallbackFoldTitle(rawType: unknown): string {
  const text = typeof rawType === 'string' && rawType !== '' ? rawType : 'note'
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * `blockquote` — `remarkObsidianCallout` marks a callout blockquote's hast node with
 * `dataCalloutKind` (plus optional `dataCalloutTitle`/`dataCalloutFold`). Anything else is a
 * plain quote and falls through to a bare `<blockquote>`, matching basalt's own default for the
 * non-alert case. A fold marker (`dataCalloutFold`) sets `Callout`'s `fold`; without one the
 * callout is always expanded.
 */
export function ObsidianBlockquote({ node, children }: BlockquoteProps) {
  const kind = node?.properties?.['dataCalloutKind']
  if (!isCalloutKind(kind)) return <blockquote>{children}</blockquote>

  const titleProp = node?.properties?.['dataCalloutTitle']
  const title = typeof titleProp === 'string' ? titleProp : undefined
  const fold = node?.properties?.['dataCalloutFold']

  if (isCalloutFold(fold)) {
    return (
      <Callout
        tone={kind}
        title={title ?? fallbackFoldTitle(node?.properties?.['dataCallout'])}
        fold={fold}
      >
        {children}
      </Callout>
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

type FetchedImage =
  | { readonly status: 'pending' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly src: string }

/**
 * Loads `src` through `fetchImage` and hands back a blob URL for it, revoked when `src` changes or
 * the image unmounts. `fetchImage` resolving `undefined` means "draw `src` as it is" (an external
 * URL needing no credential); a rejection is `failed`. Settled state is keyed by the `src` it was
 * loaded for, so a changed `src` reads as pending on the render it changes, not one render later.
 */
function useFetchedImage(
  src: string,
  fromPath: string,
  fetchImage: VaultImageFetcher,
): FetchedImage {
  const [loaded, setLoaded] = useState<{ readonly for: string; readonly result: FetchedImage }>()

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | undefined
    const load = async () => {
      let result: FetchedImage
      try {
        const blob = await fetchImage(src, fromPath)
        if (cancelled) return
        if (blob === undefined) {
          result = { status: 'ready', src }
        } else {
          objectUrl = URL.createObjectURL(blob)
          result = { status: 'ready', src: objectUrl }
        }
      } catch {
        if (cancelled) return
        result = { status: 'failed' }
      }
      setLoaded({ for: src, result })
    }
    void load()
    return () => {
      cancelled = true
      // The blob URL below is revoked, so a result keyed to this src must not outlive it (A -> B -> A).
      setLoaded(undefined)
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl)
    }
  }, [src, fromPath, fetchImage])

  return loaded?.for === src ? loaded.result : { status: 'pending' }
}

/**
 * `img` for a vault whose images need a fetch (`VaultProvider`'s `fetchImage`): fetches `src`,
 * then draws {@link ObsidianImage} from the blob URL, so sizing and inline-icon handling stay in
 * one place. Nothing is drawn while the bytes load; a failed load draws the alt text, like a refused
 * URL. A factory because the fetch closes over the note's path, so `useObsidianMarkdown` builds it
 * once per `[fetchImage, path]`; without a `fetchImage` it returns {@link ObsidianImage} itself.
 */
export function createObsidianImageComponent({
  fetchImage,
  fromPath,
}: {
  readonly fetchImage: VaultImageFetcher | undefined
  readonly fromPath: string
}) {
  if (fetchImage === undefined) return ObsidianImage
  return function FetchedObsidianImage(props: ImgProps) {
    const { src, alt } = props
    if (typeof src !== 'string' || src === '') return <ObsidianImage {...props} />
    return (
      <FetchedImageView
        {...props}
        src={src}
        fromPath={fromPath}
        fetchImage={fetchImage}
        alt={alt}
      />
    )
  }
}

function FetchedImageView({
  fromPath,
  fetchImage,
  src,
  ...rest
}: ImgProps & {
  readonly src: string
  readonly fromPath: string
  readonly fetchImage: VaultImageFetcher
}) {
  const image = useFetchedImage(src, fromPath, fetchImage)
  if (image.status === 'pending') return null
  if (image.status === 'failed') return rest.alt ? <span>{rest.alt}</span> : null
  return <ObsidianImage {...rest} src={image.src} />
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

/** `300x200` or `300` as a display size; anything else is none. */
function embedSizeOf(value: unknown): VaultEmbed['size'] {
  if (typeof value !== 'string') return undefined
  const [width, height] = value.split('x').map(Number)
  if (width === undefined || !Number.isFinite(width)) return undefined
  return height === undefined || !Number.isFinite(height) ? { width } : { width, height }
}

type SpanOptions = {
  readonly renderEmbed: VaultEmbedRenderer | undefined
  readonly hrefForAttachment: VaultContextValue['hrefForAttachment']
}

/**
 * `span` — `remarkObsidianTag` marks an inline `#tag` with `dataTag`; it draws as a quiet,
 * monospaced token. `remarkObsidianMath` marks inline math with `dataMath`; it draws as MathML.
 * `remarkObsidianWikilink` marks an embed of a file that is not a note with `dataEmbed="file"`; the
 * vault's `renderEmbed` draws it (not inside a link preview or past the embed depth), else a chip with the file name, a link when `hrefForAttachment` gives a
 * URL. Any other span (a footnote's, say) falls through untouched.
 */
export function createObsidianSpanComponent({ renderEmbed, hrefForAttachment }: SpanOptions) {
  return function ObsidianSpan({ node, children, ...rest }: SpanProps) {
    const embedsDrawn = useEmbedsDrawn()
    const props = node?.properties
    if (props?.['dataMath'] === 'inline') {
      return <MathView tex={mathSource(node)} block={false} />
    }
    const tag = props?.['dataTag']
    if (typeof tag === 'string') {
      return (
        <span {...rest} data-tag={tag} className={classes.tag}>
          {children}
        </span>
      )
    }
    const path = props?.['dataEmbedPath']
    const target = props?.['dataEmbedTarget']
    const fromPath = props?.['dataEmbedFrom']
    if (
      props?.['dataEmbed'] === 'file' &&
      typeof path === 'string' &&
      typeof target === 'string' &&
      typeof fromPath === 'string'
    ) {
      const anchor = props['dataEmbedAnchor']
      const size = embedSizeOf(props['dataEmbedSize'])
      const embed: VaultEmbed = {
        target,
        path,
        fromPath,
        ...(typeof anchor === 'string' && { anchor }),
        ...(size !== undefined && { size }),
      }
      // A link preview, or an embed nested too deep, shows text, not the host's viewer: the chip.
      if (renderEmbed !== undefined && embedsDrawn) return <>{renderEmbed(embed)}</>
      const href = hrefForAttachment({ path, target, fromPath, anchor: embed.anchor })
      return (
        <span {...rest} data-embed="file" className={classes.fileEmbed}>
          {href === undefined ? children : <a href={href}>{children}</a>}
        </span>
      )
    }
    return <span {...rest}>{children}</span>
  }
}

/**
 * `div` — `remarkObsidianWikilink` turns a paragraph holding only a note embed into a `div` marked
 * `data-embed="note"`, drawn as {@link NoteEmbed}; `remarkObsidianMath` makes a display formula a
 * `div` marked `data-math="block"`. Any other div falls through untouched.
 */
export function ObsidianDiv({ node, children, ...rest }: DivProps) {
  const embedsDrawn = useEmbedsDrawn()
  if (node?.properties?.['dataMath'] === 'block') {
    return <MathView tex={mathSource(node)} block />
  }
  const props = node?.properties
  const path = props?.['dataEmbedPath']
  if (props?.['dataEmbed'] === 'note' && typeof path === 'string') {
    const anchor = props['dataEmbedAnchor']
    return <NoteEmbed path={path} anchor={typeof anchor === 'string' ? anchor : undefined} />
  }
  const from = props?.['dataEmbedFrom']
  // A link preview, or an embed nested too deep, draws no base.
  if (props?.['dataEmbed'] === 'base' && typeof path === 'string' && typeof from === 'string') {
    const anchor = props['dataEmbedAnchor']
    const view = typeof anchor === 'string' ? anchor : undefined
    return embedsDrawn ? <BaseEmbed path={path} thisPath={from} view={view} /> : null
  }
  return <div {...rest}>{children}</div>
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
  // oxlint-disable-next-line basalt/primitive-bypass -- unreachable fallback for markdown-authored HTML; see the comment above; no basalt-ui gap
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
/** `mdast-util-to-hast` percent-encodes the `^` of a block link (`/Note#%5Eid`). */
const BLOCK_FRAGMENT_RE = /#%5E/i

function decodeBlockFragment(href: string): string {
  return href.replace(BLOCK_FRAGMENT_RE, '#^')
}

export function createObsidianLinkComponent(
  renderLink: VaultLinkRenderer,
  linkPreview: VaultLinkPreview | undefined,
) {
  return function ObsidianLink({ href, children, node, ...rest }: LinkProps) {
    if (href === undefined) return <span {...rest}>{children}</span>

    const isWikilink = node?.properties?.['dataWikilink'] !== undefined
    if (isWikilink) {
      const link = renderLink(
        BLOCK_FRAGMENT_RE.test(href) ? decodeBlockFragment(href) : href,
        children,
      )
      const path = node?.properties?.['dataWikilinkPath']
      if (linkPreview === undefined || typeof path !== 'string') return link
      const anchor = node?.properties?.['dataWikilinkAnchor']
      return (
        <LinkPreview
          path={path}
          anchor={typeof anchor === 'string' ? anchor : undefined}
          delay={linkPreview.delay}
          load={linkPreview.load}
        >
          {link}
        </LinkPreview>
      )
    }

    const external = href.startsWith('http://') || href.startsWith('https://')
    return (
      <a href={href} {...rest} {...(external && { target: '_blank', rel: 'noreferrer noopener' })}>
        {children}
      </a>
    )
  }
}
