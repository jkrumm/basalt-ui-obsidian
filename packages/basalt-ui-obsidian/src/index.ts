/**
 * `basalt-ui-obsidian` — React components that render a vault index through basalt-ui's content and
 * shell primitives. The framework-free reader is the same package's `./core` entry; this entry point
 * never re-exports it.
 *
 * The package deliberately adds NO markdown renderer of its own: `NoteView` drives basalt-ui's
 * `<Markdown>` and supplies Obsidian-specific behaviour through the two seams that component
 * already has — `remarkPlugins` (wikilinks, callouts, image size hints) and per-element
 * `components` overrides. Anything visual stays basalt-ui's; anything Obsidian-shaped is here.
 */
export { headingFragment } from './core/slug.js'
export { encodeSlugPath, useVault, VaultProvider } from './context.js'
export type {
  VaultChevronRenderer,
  VaultContextValue,
  VaultEmbed,
  VaultEmbedRenderer,
  VaultFileHrefResolver,
  VaultHrefResolver,
  VaultImageFetcher,
  VaultLinkRenderer,
  VaultNoteLoader,
  VaultProviderProps,
} from './context.js'

export { NoteView } from './render/note-view.js'
export type { NoteViewProps } from './render/note-view.js'
export { BaseEmbed } from './render/base-embed.js'
export type { BaseEmbedProps } from './render/base-embed.js'
export { useObsidianMarkdown } from './render/use-obsidian-markdown.js'
export type { ObsidianMarkdownConfig } from './render/use-obsidian-markdown.js'

export { VaultGraph } from './graph/vault-graph.js'
export type { VaultGraphProps } from './graph/vault-graph.js'
export {
  applyGraphOptions,
  DEFAULT_GRAPH_OPTIONS,
  GraphControls,
  useGraphOptions,
} from './graph/graph-controls.js'
export type {
  AppliedGraphOptions,
  GraphControlsProps,
  GraphOptions,
  GraphOptionsHandle,
} from './graph/graph-controls.js'

export { VaultNav } from './nav/vault-nav.js'
export type { VaultNavProps } from './nav/vault-nav.js'
export { Backlinks } from './nav/backlinks.js'
export type { BacklinkEntry, BacklinksProps } from './nav/backlinks.js'
export { TagIndex } from './nav/tag-index.js'
export type { TagIndexProps } from './nav/tag-index.js'
export {
  folderPath,
  searchVaultIndex,
  toVaultPaletteResults,
  useVaultSearch,
} from './nav/use-vault-search.js'
export type {
  ToVaultPaletteResultsOptions,
  UseVaultSearchOptions,
  UseVaultSearchResult,
  VaultPaletteResult,
  VaultSearchHit,
} from './nav/use-vault-search.js'

// Five reusable vault navigation panels — the shared body of both the desktop sidebar and a
// consumer's own mobile routes. Each is a flat, unstyled-container list a consumer wraps in its own
// scroll area; see `panels/panel.module.css`'s own doc for the row-chrome contract they share.
export { NoteList, NoteRow } from './panels/note-list.js'
export type { NoteListProps, NoteRowProps } from './panels/note-list.js'
export { VaultTreePanel } from './panels/tree-panel.js'
export type { VaultTreePanelProps } from './panels/tree-panel.js'
export { VaultTagsPanel } from './panels/tags-panel.js'
export type { VaultTagsPanelProps } from './panels/tags-panel.js'
export { VaultBookmarksPanel } from './panels/bookmarks-panel.js'
export type { VaultBookmarksPanelProps } from './panels/bookmarks-panel.js'
export { VaultRecentPanel } from './panels/recent-panel.js'
export type { VaultRecentPanelProps } from './panels/recent-panel.js'
export { BookmarkToggle } from './panels/bookmark-toggle.js'
export type { BookmarkToggleProps } from './panels/bookmark-toggle.js'
export { localBookmarkStore, useBookmarks } from './panels/use-bookmarks.js'
export type { BookmarkStore, UseBookmarks } from './panels/use-bookmarks.js'
export { recordNoteView, useRecentlyViewed } from './panels/use-recently-viewed.js'
export type { RecentView } from './panels/use-recently-viewed.js'
export { VaultSearchPanel } from './panels/search-panel.js'
export type { VaultSearchPanelProps } from './panels/search-panel.js'

export { NoteHistoryPanel } from './history/note-history-panel.js'
export type { NoteHistoryPanelProps } from './history/note-history-panel.js'

export { NoteTabs } from './tabs/note-tabs.js'
export type { NoteTabsProps } from './tabs/note-tabs.js'
export { localTabsStore, useNoteTabs } from './tabs/use-note-tabs.js'
export type { TabsStore, UseNoteTabs, UseNoteTabsOptions } from './tabs/use-note-tabs.js'

export {
  createObsidianImageComponent,
  createObsidianLinkComponent,
  ObsidianBlockquote,
  ObsidianImage,
} from './render/obsidian-components.js'
