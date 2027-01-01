/**
 * `useObsidianMarkdown` — the props basalt-ui's `<Markdown>` needs to render one note's body:
 * the Obsidian remark plugins (`basalt-ui-obsidian/core/remark`) wired to this note's own `path`, the
 * `blockquote`/`a`/`img`/`td`/`th`/`li`/`input`/`span`/`div` overrides that read what those plugins
 * (or, for the plain GFM shapes, react-markdown itself) wrote, the `dataview`/`dataviewjs` fence
 * renderer. basalt-ui 3's sanitizer allow-lists the callout and wikilink `data-*` attributes; the
 * rest (`mark`, tags, embeds, math) go in as `sanitize` additions.
 *
 * Every returned value is `useMemo`'d on the inputs that can change it: `remarkPlugins` and the `a`
 * override on `[resolveWikilink, resolveEmbed, path]`/`[renderLink, linkPreview, linkPreviews]`, `components` on the link, image and span (`[renderEmbed, hrefForAttachment]`) overrides,
 * `fenceRenderers` is a module-level constant. `<Markdown>` feeds
 * `components`/`remarkPlugins` straight into `React.memo`-gated streaming block renderers (see the
 * module JSDoc + the `fenceRenderers` prop doc in basalt's `markdown.tsx`), so an inline
 * object/array literal here would defeat that memoization on every parent render.
 */
import { useMemo } from 'react'
import {
  remarkObsidianBlockId,
  remarkObsidianCallout,
  remarkObsidianHighlight,
  remarkObsidianImageSize,
  remarkObsidianMath,
  remarkObsidianTag,
  remarkObsidianWikilink,
} from '../core/remark/index.js'
import type { MarkdownProps } from 'basalt-ui/content'

import { useVault } from '../context.js'
import {
  createObsidianLinkComponent,
  OBSIDIAN_FENCE_RENDERERS,
  createObsidianImageComponent,
  createObsidianSpanComponent,
  ObsidianBlockquote,
  ObsidianDiv,
  ObsidianListItem,
  ObsidianTableCell,
  ObsidianTableHeaderCell,
  ObsidianTaskCheckbox,
} from './obsidian-components.js'

export type ObsidianMarkdownConfig = {
  /** Vault-relative path of the note being rendered — wikilink resolution is relative to this. */
  readonly path: string
  /** Whether a wikilink in this body opens a preview of its note (when the vault turned previews on). Default: true. */
  readonly linkPreviews?: boolean
}

/** The subset of the trusted `Markdown` props this hook produces — spread into
 * `<Markdown {...x} contentTrust="trusted">`. */
export type ObsidianMarkdownProps = Pick<
  Extract<MarkdownProps, { contentTrust: 'trusted' }>,
  'remarkPlugins' | 'components' | 'fenceRenderers' | 'sanitize'
>

/**
 * What the sanitizer lets through beyond basalt-ui's own allow-list (the callout and wikilink
 * markers): a module-level constant, since `Markdown` memoizes its pipeline on it.
 */
const OBSIDIAN_SANITIZE: NonNullable<ObsidianMarkdownProps['sanitize']> = {
  allowTags: ['mark'],
  allowAttrs: {
    a: ['data-wikilink-path', 'data-wikilink-anchor'],
    span: [
      'data-tag',
      'data-math',
      'data-embed',
      'data-embed-path',
      'data-embed-target',
      'data-embed-from',
      'data-embed-anchor',
      'data-embed-size',
    ],
    div: ['data-embed', 'data-embed-path', 'data-embed-anchor', 'data-embed-from', 'data-math'],
  },
}

export function useObsidianMarkdown({
  path,
  linkPreviews = true,
}: ObsidianMarkdownConfig): ObsidianMarkdownProps {
  const {
    index,
    resolveWikilink,
    resolveEmbed,
    hrefForAttachment,
    renderEmbed,
    renderLink,
    fetchImage,
    linkPreview,
  } = useVault()

  // unified's `PluggableList` expects the ATTACHER itself (a bare plugin function it calls to
  // produce the transformer, or a `[plugin, options]` tuple) — NOT an already-invoked transformer.
  // Calling `remarkObsidianWikilink({...})` here and putting the RESULT in this array would hand
  // unified a `(tree) => void` transformer that it then calls AS an attacher (with no `tree`
  // argument), which is what a prior version of this file did and which crashed inside
  // `findAndReplace` on an `undefined` tree.
  const remarkPlugins = useMemo<NonNullable<ObsidianMarkdownProps['remarkPlugins']>>(
    () => [
      // First: it reads text nodes by their source position, which the plugins below discard.
      remarkObsidianMath,
      [
        remarkObsidianWikilink,
        {
          resolve: (target: string, anchor?: string) => resolveWikilink(target, path, anchor),
          resolveEmbed: (target: string) => resolveEmbed?.(target, path),
          resolveNotePath: (target: string) => index.resolve(target, path)?.path,
          resolveFilePath: (target: string) => index.resolveFile(target, path),
          fromPath: path,
        },
      ],
      remarkObsidianImageSize,
      remarkObsidianCallout,
      remarkObsidianHighlight,
      remarkObsidianTag,
      remarkObsidianBlockId,
    ],
    [index, resolveWikilink, resolveEmbed, path],
  )

  const linkComponent = useMemo(
    () => createObsidianLinkComponent(renderLink, linkPreviews ? linkPreview : undefined),
    [renderLink, linkPreview, linkPreviews],
  )

  const imageComponent = useMemo(
    () => createObsidianImageComponent({ fetchImage, fromPath: path }),
    [fetchImage, path],
  )

  const spanComponent = useMemo(
    () => createObsidianSpanComponent({ renderEmbed, hrefForAttachment }),
    [renderEmbed, hrefForAttachment],
  )

  const components = useMemo<NonNullable<ObsidianMarkdownProps['components']>>(
    () => ({
      blockquote: ObsidianBlockquote,
      a: linkComponent,
      img: imageComponent,
      td: ObsidianTableCell,
      th: ObsidianTableHeaderCell,
      li: ObsidianListItem,
      input: ObsidianTaskCheckbox,
      span: spanComponent,
      div: ObsidianDiv,
    }),
    [linkComponent, imageComponent, spanComponent],
  )

  return {
    remarkPlugins,
    components,
    fenceRenderers: OBSIDIAN_FENCE_RENDERERS,
    sanitize: OBSIDIAN_SANITIZE,
  }
}
