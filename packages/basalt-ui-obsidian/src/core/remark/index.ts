/**
 * `basalt-ui-obsidian/core/remark` — unified/remark plugins for the Obsidian-flavored markdown
 * syntax `readVault` doesn't otherwise touch: wikilinks and note embeds, the pipe-encoded image size
 * hint, callouts, highlights, inline tags, block ids and math. Framework-free — operate on mdast only, no assumptions about the eventual renderer.
 */
export { remarkObsidianWikilink } from './wikilink.js'
export type { RemarkObsidianWikilinkOptions } from './wikilink.js'

export { remarkObsidianImageSize } from './image-size.js'

export { remarkObsidianBlockId } from './block-id.js'

export { remarkObsidianHighlight } from './highlight.js'

export { isMathNode, remarkObsidianMath } from './math.js'

export { remarkObsidianTag } from './tag.js'

export { OBSIDIAN_CALLOUT_KIND, remarkObsidianCallout } from './callout.js'
export type { CalloutKind, ObsidianCalloutData } from './callout.js'
