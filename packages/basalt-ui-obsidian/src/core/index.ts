/**
 * `basalt-ui-obsidian/core` — framework-free (no React, no DOM) parsing of an Obsidian vault
 * directory into a `VaultIndex`: every note, Obsidian's wikilink resolution semantics, backlinks,
 * tags, and a folder/file nav tree. See `./remark` for the Obsidian-flavored remark plugins and
 * `./search` for the MiniSearch index builder — both are separate subpath exports so a consumer
 * that only needs vault reading doesn't pull in unified/MiniSearch types.
 *
 * Nothing under src/core imports React, basalt-ui or a file outside src/core;
 * `tests/core/boundary.test.ts` fails when one does.
 */
export { readVault } from './vault-reader.js'
export { addBookmark, readBookmarks, removeBookmark } from './bookmarks.js'
export { BaseError, parseBase, runBaseView } from './base.js'
export { extractBacklinkContext } from './backlink-context.js'
export { diffLines } from './diff.js'
export { gitNoteHistory } from './history-git.js'
export { resolveLinkPath } from './links.js'
export {
  activate,
  activeTab,
  back,
  closeOtherTabs,
  closeTab,
  EMPTY_TABS,
  forward,
  moveTab,
  openNote,
  pin,
  pruneTabs,
  reopenClosed,
  tabPath,
} from './tabs.js'
export { headingFragment, slugify } from './slug.js'
export {
  filterGraph,
  findNodes,
  graphFolders,
  graphOf,
  layoutGraph,
  localGraph,
  neighboursOf,
  nodeRadius,
  simulateGraph,
  topFolder,
} from './graph.js'
export { collectSortingSpecs, parseSortingSpec, readFolderIcons } from './nav-config.js'

export type {
  GraphEdge,
  GraphFilter,
  GraphForces,
  GraphLayoutOptions,
  GraphNode,
  GraphOfOptions,
  GraphPoint,
  GraphSimulation,
  VaultGraph,
} from './graph.js'
export type { BookmarkMatch } from './bookmark-match.js'
export type {
  Base,
  BaseColumn,
  BaseDirection,
  BaseFilter,
  BaseGroup,
  BaseResult,
  BaseRow,
  BaseSort,
  BaseView,
} from './base.js'
export type { DiffLine } from './diff.js'
export type { NoteTab, TabsState } from './tabs.js'
export type { NoteHistory, Revision } from './history.js'
export type {
  ReadVaultOptions,
  VaultBacklink,
  VaultBookmark,
  VaultHeading,
  VaultIndex,
  VaultLink,
  VaultNote,
  VaultTreeNode,
} from './types.js'
