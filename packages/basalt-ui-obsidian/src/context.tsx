/**
 * `VaultProvider` / `useVault` — the one seam every component in this package reads from.
 *
 * The browser never runs `readVault` (it needs a filesystem). It fetches a `VaultBundle` emitted
 * at build time and rehydrates it with `fromVaultBundle`, so the provider takes an already-built
 * `VaultIndex` and adds the things a renderer needs on top of it: how a note path becomes a URL
 * (`hrefFor`), how a URL becomes a link element in whatever router the host app uses (`renderLink`),
 * and how a `VaultTreeNode.icon` name becomes an element (`renderIcon`). All three are
 * consumer-supplied — this package stays router-agnostic AND icon-library-agnostic, the same way
 * basalt-ui's `LinkComponent` seam does for routing. `renderIcon` has no default (unlike
 * `renderLink`'s plain `<a>`): there is no icon-library-free fallback for a per-node Iconize icon,
 * so a missing seam or a missing icon both mean "nothing of the consumer's" for that slot, and
 * `VaultNav` draws basalt-ui's own folder or file glyph.
 *
 * `VaultNav` is the one exception to `renderLink`: its rows are basalt-ui's `Tree`, which links
 * through the `LinkComponent` on `BasaltProvider`.
 */
import { createContext, use, useMemo } from 'react'
import type { ReactNode } from 'react'
import type { VaultIndex, VaultNote } from './core/index.js'
import type { BookmarkStore } from './panels/use-bookmarks.js'

/** Turns a resolved note (plus an optional heading anchor) into an href. */
export type VaultHrefResolver = (note: VaultNote, anchor?: string) => string

/** Renders an internal link. `href` is already the output of {@link VaultHrefResolver}. */
export type VaultLinkRenderer = (href: string, children: ReactNode) => ReactNode

/** Renders a `VaultTreeNode.icon` name (an Iconize id like `LiCamera`) as an element. */
export type VaultIconRenderer = (iconName: string) => ReactNode

/**
 * Loads one image's bytes for a note, for an image the browser cannot request by itself (a URL that
 * needs an `Authorization` header). `src` is the image's URL — what `resolveEmbed` returned for an
 * embed, or the `src` a Markdown image carries — and `fromPath` the vault path of the note drawing
 * it. Resolve `undefined` for an image that needs no fetch (an external URL): it draws from `src`
 * as it is, so the consumer decides which URLs ever see a credential. A rejection draws the image's
 * alt text instead.
 */
export type VaultImageFetcher = (src: string, fromPath: string) => Promise<Blob | undefined>

/** @deprecated Not read since `VaultNav` draws its rows with basalt-ui's `Tree`, which has its own
 * chevron. Kept so a consumer that passes it still compiles. */
export type VaultChevronRenderer = () => ReactNode

/** What a `renderEmbed` is asked to draw: one embed of a file that is not a note. */
export type VaultEmbed = {
  /** The target as written, `drawing.excalidraw`. */
  readonly target: string
  /** Vault-relative path of the file it resolves to. */
  readonly path: string
  /** Vault-relative path of the note holding the embed. */
  readonly fromPath: string
  /** The `#anchor` text, when written (`![[doc.pdf#page=3]]`). */
  readonly anchor?: string
  /** The `|300x200` display size, when written; `|300` gives only a width. */
  readonly size?: { readonly width?: number; readonly height?: number }
}

/**
 * The href of the host's page for an attachment (a drawing, a PDF), by its vault-relative path;
 * `anchor` is the `#` text of the link, when written.
 */
export type VaultFileHrefResolver = (path: string, anchor?: string) => string | undefined

/** Draws an embed of a file that is not a note — see `VaultProviderProps.renderEmbed`. */
export type VaultEmbedRenderer = (embed: VaultEmbed) => ReactNode

/**
 * Reads one note's text for a link preview, for a host whose index carries no bodies: the file's
 * text, with or without its frontmatter.
 */
export type VaultNoteLoader = (path: string) => Promise<string>

/** A link preview's settings. Present only when the vault turned previews on. */
export type VaultLinkPreview = {
  /** Milliseconds of pointer hover before the panel opens. */
  readonly delay: number
  /** `undefined` when the consumer supplied none — the preview then reads the index's body. */
  readonly load?: VaultNoteLoader | undefined
}

/** The hover delay a `preview` gets when it names none. */
const DEFAULT_PREVIEW_DELAY_MS = 400

function previewDelayOf(preview: VaultProviderProps['preview']): number | undefined {
  if (preview === undefined || preview === false) return undefined
  if (preview === true) return DEFAULT_PREVIEW_DELAY_MS
  return preview.delay ?? DEFAULT_PREVIEW_DELAY_MS
}

export type VaultContextValue = {
  readonly index: VaultIndex
  readonly hrefFor: VaultHrefResolver
  readonly renderLink: VaultLinkRenderer
  /** `undefined` when the consumer supplied none — see the module doc for why there's no default. */
  readonly renderIcon: VaultIconRenderer | undefined
  /** @deprecated See {@link VaultChevronRenderer}. */
  readonly renderChevron: VaultChevronRenderer | undefined
  /**
   * Resolves a raw wikilink target from a note to a complete href, anchor included, or `undefined`
   * for a dead link or an attachment with no href (see `hrefForAttachment`). This is exactly the callback `remarkObsidianWikilink` wants — it is built
   * here so the anchor-slugging rule lives in one place.
   */
  readonly resolveWikilink: (
    target: string,
    fromPath: string,
    anchor?: string,
  ) => string | undefined
  /**
   * The href of a resolved attachment: `hrefForFile`'s, else the URL `resolveEmbed` serves the
   * file from, else `undefined`.
   */
  readonly hrefForAttachment: (file: {
    readonly path: string
    readonly target: string
    readonly fromPath: string
    readonly anchor?: string | undefined
  }) => string | undefined
  /** `undefined` when the consumer supplied none — image embeds then stay text. */
  readonly resolveEmbed: ((target: string, fromPath: string) => string | undefined) | undefined
  /** `undefined` when the consumer supplied none — a file embed is then a chip with the file name. */
  readonly renderEmbed: VaultEmbedRenderer | undefined
  /** `undefined` when the consumer supplied none — images then draw straight from their `src`. */
  readonly fetchImage: VaultImageFetcher | undefined
  /** `undefined` unless the consumer turned previews on — a wikilink is then a plain link. */
  readonly linkPreview: VaultLinkPreview | undefined
  /** `undefined` when the consumer supplied none — favourites are then read-only. */
  readonly bookmarks: BookmarkStore | undefined
}

const VaultContext = createContext<VaultContextValue | undefined>(undefined)

export type VaultProviderProps = {
  readonly index: VaultIndex
  /** Default: `/${note.slug}` with the anchor slugged via the note's own heading slugs. */
  readonly hrefFor?: VaultHrefResolver
  /** Default: a plain `<a href>`. Supply a router `<Link>` for client-side navigation. `VaultNav`
   * does not read it: give `BasaltProvider` a `link` (`routerDefaults().link`) for its rows. */
  readonly renderLink?: VaultLinkRenderer
  /**
   * Default: `VaultNav` draws basalt-ui's own folder or file glyph. The same glyph stands in for a
   * name this renderer returns nothing for.
   */
  readonly renderIcon?: VaultIconRenderer
  /** @deprecated See {@link VaultChevronRenderer}. */
  readonly renderChevron?: VaultChevronRenderer
  /**
   * The href of a plain link to a file that is not a note (`[[drawing.excalidraw]]`): the host's
   * page for it, drawn through `renderLink`. The chip of a file embed links there too. Default, and
   * when it returns `undefined`: the URL `resolveEmbed` gives, else the link stays text.
   */
  readonly hrefForFile?: VaultFileHrefResolver
  /**
   * Maps an image embed (`![[file.svg]]`) in the note at `fromPath` to the URL serving the file.
   * Default: none, and the embed renders as text — this package serves no vault files.
   */
  readonly resolveEmbed?: (target: string, fromPath: string) => string | undefined
  /**
   * Draws an embed of a file that is not a note or an image (`![[drawing.excalidraw]]`) that
   * resolves to a vault attachment: the host's viewer for it (this package holds the slot, not a
   * drawing viewer). Default: none, and the embed is a chip with the file name, a link when
   * `hrefForFile` or `resolveEmbed` gives it a URL. Keep it stable (a module-level or `useCallback` one): a new
   * identity re-renders every note body.
   */
  readonly renderEmbed?: VaultEmbedRenderer
  /**
   * Loads an image's bytes when its URL needs a header the browser's own `<img>` request cannot
   * send (a bearer token). Every image a note draws, an embed or a relative one, goes through it
   * and draws from a blob URL, revoked when the image unmounts. Default: none, and an image draws
   * straight from its `src`. Keep the function stable (a module-level or `useCallback` one): a new
   * identity reloads every image.
   */
  readonly fetchImage?: VaultImageFetcher
  /**
   * Where favourites are stored and changed. Default: none, and the bookmarks panel is read-only
   * (`index.bookmarks`) with no add or remove control. Keep it stable (memoise it): a new identity
   * resubscribes every reader.
   */
  readonly bookmarks?: BookmarkStore
  /**
   * Opens a linked note's opening text beside a wikilink: on pointer hover after `delay` ms (default
   * 400), at once on keyboard focus, closed by leave, blur or Escape. A link still navigates. Default:
   * off. A pointer that cannot hover (touch) gets no hover preview.
   *
   * A host whose index carries no note bodies passes `load`: each time a panel opens it reads the
   * linked note's text (the file's text, with or without frontmatter) and redraws when it resolves.
   * Cache in the loader if a read is costly, and keep it stable: a new identity re-renders every
   * note body.
   */
  readonly preview?: boolean | { readonly delay?: number; readonly load?: VaultNoteLoader }
  readonly children: ReactNode
}

/**
 * Percent-encodes each path segment of a vault slug, leaving the `/` separators intact.
 *
 * Vault slugs are filesystem names, and Obsidian allows characters that are structural in a URL:
 * `#` starts a fragment, `?` a query, `%` an escape. `/Areas/Notes/C# basics` would route to
 * `/Areas/Notes/C` with a `# basics` fragment and the note would be unreachable — from a wikilink,
 * the nav tree, and search alike. Spaces and umlauts (`Ernährungsplan`) merely look wrong; the
 * first three actually break routing.
 */
export function encodeSlugPath(slug: string): string {
  return slug.split('/').map(encodeURIComponent).join('/')
}

function defaultHrefFor(note: VaultNote, anchor?: string): string {
  const base = `/${encodeSlugPath(note.slug)}`
  if (anchor === undefined || anchor === '') return base
  // Obsidian anchors are heading TEXT. Prefer the note's own parsed heading slug so the href
  // matches the id the renderer actually emitted; fall back to the raw text when the heading is
  // gone (a stale link), which at least degrades to a visible, debuggable fragment.
  const heading = note.headings.find((h) => h.text.toLowerCase() === anchor.toLowerCase())
  return `${base}#${heading?.slug ?? anchor}`
}

function defaultRenderLink(href: string, children: ReactNode): ReactNode {
  return <a href={href}>{children}</a>
}

export function VaultProvider({
  index,
  hrefFor,
  renderLink,
  renderIcon,
  renderChevron,
  hrefForFile,
  resolveEmbed,
  renderEmbed,
  fetchImage,
  bookmarks,
  preview,
  children,
}: VaultProviderProps) {
  const previewDelay = previewDelayOf(preview)
  const previewLoad = typeof preview === 'object' ? preview.load : undefined
  const value = useMemo<VaultContextValue>(() => {
    const href = hrefFor ?? defaultHrefFor
    const hrefForAttachment: VaultContextValue['hrefForAttachment'] = (file) =>
      hrefForFile?.(file.path, file.anchor) ?? resolveEmbed?.(file.target, file.fromPath)
    return {
      index,
      hrefFor: href,
      renderLink: renderLink ?? defaultRenderLink,
      renderIcon,
      renderChevron,
      resolveEmbed,
      renderEmbed,
      fetchImage,
      linkPreview:
        previewDelay === undefined ? undefined : { delay: previewDelay, load: previewLoad },
      // Bound once here, so a store built from a class works and the hook's subscribe stays stable.
      bookmarks: bookmarks && {
        read: () => bookmarks.read(),
        add: (bookmark) => bookmarks.add(bookmark),
        remove: (match) => bookmarks.remove(match),
        subscribe: (listener) => bookmarks.subscribe(listener),
      },
      hrefForAttachment,
      resolveWikilink: (target, fromPath, anchor) => {
        const note = index.resolve(target, fromPath)
        if (note !== undefined) return href(note, anchor)
        const path = index.resolveFile(target, fromPath)
        return path === undefined
          ? undefined
          : hrefForAttachment({ path, target, fromPath, anchor })
      },
    }
  }, [
    index,
    hrefFor,
    renderLink,
    renderIcon,
    renderChevron,
    hrefForFile,
    resolveEmbed,
    renderEmbed,
    fetchImage,
    bookmarks,
    previewDelay,
    previewLoad,
  ])

  return <VaultContext value={value}>{children}</VaultContext>
}

export function useVault(): VaultContextValue {
  const value = use(VaultContext)
  if (value === undefined) throw new Error('useVault must be used inside a <VaultProvider>')
  return value
}
