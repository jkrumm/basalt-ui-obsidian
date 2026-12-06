/**
 * `useObsidianMarkdown` — the props basalt-ui's `<Markdown>` needs to render one note's body:
 * the three Obsidian remark plugins (`obsidian-vault-core/remark`) wired to this note's own
 * `path`, the `blockquote`/`a`/`img`/`td`/`th`/`li`/`input` overrides that read what those plugins
 * (or, for the plain GFM shapes, react-markdown itself) wrote, the `dataview`/`dataviewjs` fence
 * renderer, and the `sanitize` extension that keeps `Markdown`'s trailing `rehype-sanitize`
 * pass from stripping any of their attributes back off.
 *
 * Every returned value is `useMemo`'d on the inputs that can change it: `remarkPlugins` and the `a`
 * override on `[resolveWikilink, path]`/`[renderLink]`, `components` on the link override,
 * `sanitize`/`fenceRenderers` are module-level constants. `<Markdown>` feeds
 * `components`/`remarkPlugins` straight into `React.memo`-gated streaming block renderers (see the
 * module JSDoc + the `fenceRenderers` prop doc in basalt's `markdown.tsx`), so an inline
 * object/array literal here would defeat that memoization on every parent render.
 */
import { useMemo } from 'react'
import {
  remarkObsidianCallout,
  remarkObsidianImageSize,
  remarkObsidianWikilink,
} from 'obsidian-vault-core/remark'
import type { MarkdownProps } from 'basalt-ui/content'

import { useVault } from '../context.js'
import {
  createObsidianLinkComponent,
  OBSIDIAN_FENCE_RENDERERS,
  ObsidianBlockquote,
  ObsidianImage,
  ObsidianListItem,
  ObsidianTableCell,
  ObsidianTableHeaderCell,
  ObsidianTaskCheckbox,
} from './obsidian-components.js'

export type ObsidianMarkdownConfig = {
  /** Vault-relative path of the note being rendered — wikilink resolution is relative to this. */
  readonly path: string
}

/** The subset of the trusted `Markdown` props this hook produces — spread into
 * `<Markdown {...x} contentTrust="trusted">`. */
export type ObsidianMarkdownProps = Pick<
  Extract<MarkdownProps, { contentTrust: 'trusted' }>,
  'remarkPlugins' | 'components' | 'fenceRenderers'
>

export function useObsidianMarkdown({ path }: ObsidianMarkdownConfig): ObsidianMarkdownProps {
  const { resolveWikilink, renderLink } = useVault()

  // unified's `PluggableList` expects the ATTACHER itself (a bare plugin function it calls to
  // produce the transformer, or a `[plugin, options]` tuple) — NOT an already-invoked transformer.
  // Calling `remarkObsidianWikilink({...})` here and putting the RESULT in this array would hand
  // unified a `(tree) => void` transformer that it then calls AS an attacher (with no `tree`
  // argument), which is what a prior version of this file did and which crashed inside
  // `findAndReplace` on an `undefined` tree.
  const remarkPlugins = useMemo<NonNullable<ObsidianMarkdownProps['remarkPlugins']>>(
    () => [
      [
        remarkObsidianWikilink,
        { resolve: (target: string, anchor?: string) => resolveWikilink(target, path, anchor) },
      ],
      remarkObsidianImageSize,
      remarkObsidianCallout,
    ],
    [resolveWikilink, path],
  )

  const linkComponent = useMemo(() => createObsidianLinkComponent(renderLink), [renderLink])

  const components = useMemo<NonNullable<ObsidianMarkdownProps['components']>>(
    () => ({
      blockquote: ObsidianBlockquote,
      a: linkComponent,
      img: ObsidianImage,
      td: ObsidianTableCell,
      th: ObsidianTableHeaderCell,
      li: ObsidianListItem,
      input: ObsidianTaskCheckbox,
    }),
    [linkComponent],
  )

  return {
    remarkPlugins,
    components,
    fenceRenderers: OBSIDIAN_FENCE_RENDERERS,
  }
}
