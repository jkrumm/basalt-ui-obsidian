/**
 * `remarkObsidianWikilink` — replaces `[[target]]` / `[[target|alias]]` / `[[target#heading]]`
 * text with mdast `link` nodes, using a consumer-supplied `resolve` callback to turn the link
 * target into a URL. An `![[image.svg]]` embed becomes an `image` node when `resolveEmbed` returns
 * a URL for it. A note embed (`![[Note]]`, `![[Note#Heading]]`, `![[Note#^id]]`) alone in its paragraph,
 * when `resolveNotePath` names the note, turns that paragraph into a `div` marked
 * `data-embed="note"` (with `data-embed-path` and `data-embed-anchor`) whose one child is the plain
 * link, so a renderer without an embed part still shows a link. An embed of a file that is not a note
 * or an image (`![[drawing.excalidraw]]`), when `resolveFilePath` names the file, becomes a `span`
 * marked `data-embed="file"` (a `.base` file alone in its paragraph makes that paragraph a `div` marked
 * `data-embed="base"`; with `data-embed-path`, `data-embed-target`, and `data-embed-anchor` /
 * `data-embed-size` when written, and `data-embed-from` when `fromPath` is given) whose one child is the file name. Every other embed is a plain link.
 *
 * An unresolved link (the callback returns `undefined`) is replaced with a plain `text` node —
 * the simpler of the two options this library considered (the other being a `link`-shaped node
 * with a `data-wikilink-dead` marker on some enclosing parent, which has no well-defined "parent"
 * for a bare inline match). A future renderer that needs to style dead links differently can
 * re-run the same `resolve` callback itself.
 */
import { findAndReplace } from 'mdast-util-find-and-replace'
import { visit } from 'unist-util-visit'
import type { Emphasis, Image, Link, PhrasingContent, Root } from 'mdast'

import { anchorOf, WIKILINK_RE as WIKILINK_SOURCE } from '../links.js'
import './mdast-data.js'
import { isMathNode } from './math.js'

// Rebuilt from the shared pattern rather than redeclared, so this plugin and `extractLinks` can
// never drift — a private copy here already lagged one fix to the alias group. A fresh RegExp also
// keeps `lastIndex` state off the shared object.
const WIKILINK_RE = new RegExp(WIKILINK_SOURCE.source, 'g')

export type RemarkObsidianWikilinkOptions = {
  /**
   * Maps a link target to a URL. Receives the raw `#anchor` TEXT (Obsidian anchors are heading
   * text, not slugs) and must return the COMPLETE href including any fragment — slugifying the
   * anchor to match the renderer's heading ids is the caller's job, because only the caller knows
   * which slugger it uses. `headingSlug` from the package root is the one this library's own index
   * uses. An empty target with an anchor is a link within the note itself (`[[#Heading]]`).
   * Return `undefined` for a dead link.
   */
  readonly resolve: (target: string, anchor?: string) => string | undefined
  /** Maps an embedded image file's target to the URL serving it, or `undefined` to leave it be. */
  readonly resolveEmbed?: (target: string) => string | undefined
  /**
   * Maps a link's target to the vault path of the note it names, or `undefined` when there is none.
   * A link that names one carries that path (and its anchor) on the hast node, so a renderer can
   * preview the note; a note embed with a path is drawn as a block, and without one stays a link.
   */
  readonly resolveNotePath?: (target: string) => string | undefined
  /**
   * Maps an embed's target to the vault path of the attachment it names (a file that is not a
   * note), or `undefined` when there is none. Asked only for an embed that names no note and is not
   * an image. Without it a file embed is a plain link, or text when `resolve` finds no note.
   */
  readonly resolveFilePath?: (target: string) => string | undefined
  /** The vault path of the note being rendered; a file embed carries it, so its renderer need not close over it. */
  readonly fromPath?: string
}

/** The hast properties of a wikilink: its marker, and the note it names when there is one. */
function linkProperties(
  path: string | undefined,
  anchor: string | undefined,
): Record<string, string> {
  if (path === undefined) return { dataWikilink: '' }
  if (!anchor) return { dataWikilink: '', dataWikilinkPath: path }
  return { dataWikilink: '', dataWikilinkPath: path, dataWikilinkAnchor: anchor }
}

/** The note and base embeds the replacer produced, so the paragraph pass can find them by identity. */
type BlockEmbedMarks = WeakMap<PhrasingContent, Record<string, string>>

const IMAGE_TARGET_RE = /\.(png|jpe?g|gif|svg|webp|avif)$/i
/** An embed alias that is a display size (`300`, `300x200`) rather than a description. */
const SIZE_ALIAS_RE = /^\d+(x\d+)?$/

function lastSegment(target: string): string {
  const index = target.lastIndexOf('/')
  return index === -1 ? target : target.slice(index + 1)
}

/** A size alias keeps its `|` so `remarkObsidianImageSize` reads it. */
function embedAlt(target: string, alias: string | undefined): string {
  if (alias === undefined || alias === '') return lastSegment(target)
  return SIZE_ALIAS_RE.test(alias) ? `|${alias}` : alias
}

function createReplacer(
  {
    resolve,
    resolveEmbed,
    resolveNotePath,
    resolveFilePath,
    fromPath,
  }: RemarkObsidianWikilinkOptions,
  embeds: BlockEmbedMarks,
) {
  return (
    fullMatch: string,
    targetGroup: string | undefined,
    anchorGroup: string | undefined,
    aliasGroup: string | undefined,
  ): PhrasingContent | string => {
    const target = (targetGroup ?? '').trim()
    const anchor = anchorOf(anchorGroup)
    const alias = aliasGroup !== undefined ? aliasGroup.slice(1).trim() : undefined
    // `[[#Heading]]` names no note: its words are the anchor.
    const ownName = target === '' ? (anchor ?? '') : lastSegment(target)
    const displayText = alias !== undefined && alias !== '' ? alias : ownName

    if (fullMatch.startsWith('!') && IMAGE_TARGET_RE.test(target)) {
      const src = resolveEmbed?.(target)
      if (src !== undefined) {
        const image: Image = { type: 'image', url: src, alt: embedAlt(target, alias) }
        return image
      }
    }

    if (fullMatch.startsWith('!') && !IMAGE_TARGET_RE.test(target) && target !== '') {
      const filePath =
        resolveNotePath?.(target) === undefined ? resolveFilePath?.(target) : undefined
      if (filePath !== undefined) {
        const embed: Emphasis = {
          type: 'emphasis',
          children: [{ type: 'text', value: lastSegment(filePath) }],
          data: {
            hName: 'span',
            hProperties: {
              dataEmbed: 'file',
              dataEmbedPath: filePath,
              dataEmbedTarget: target,
              ...(fromPath !== undefined ? { dataEmbedFrom: fromPath } : {}),
              ...(anchor ? { dataEmbedAnchor: anchor } : {}),
              ...(alias !== undefined && SIZE_ALIAS_RE.test(alias) ? { dataEmbedSize: alias } : {}),
            },
          },
        }
        // A base lists notes: alone in its paragraph it is drawn as a block.
        if (filePath.endsWith('.base') && fromPath !== undefined) {
          embeds.set(embed, {
            dataEmbed: 'base',
            dataEmbedPath: filePath,
            dataEmbedFrom: fromPath,
            ...(anchor ? { dataEmbedAnchor: anchor } : {}),
          })
        }
        return embed
      }
    }

    // `resolve` already received the anchor and owns the whole href — appending `#${anchor}` here
    // as well produced `/note#Heading#Heading` for every anchored link.
    const url = resolve(target, anchor)
    if (url === undefined) return displayText

    const path = resolveNotePath?.(target)
    const link: Link = {
      type: 'link',
      url,
      children: [{ type: 'text', value: displayText }],
      data: { hProperties: linkProperties(path, anchor) },
    }
    if (fullMatch.startsWith('!') && path !== undefined) {
      embeds.set(link, {
        dataEmbed: 'note',
        dataEmbedPath: path,
        ...(anchor !== undefined && { dataEmbedAnchor: anchor }),
      })
    }
    return link
  }
}

export function remarkObsidianWikilink(options: RemarkObsidianWikilinkOptions) {
  const embeds: BlockEmbedMarks = new WeakMap()
  const replace = createReplacer(options, embeds)

  return (tree: Root): void => {
    findAndReplace(tree, [[WIKILINK_RE, replace]], { ignore: [isMathNode] })
    visit(tree, 'paragraph', (paragraph) => {
      const [only] = paragraph.children
      const embed =
        paragraph.children.length === 1 && only !== undefined ? embeds.get(only) : undefined
      if (embed === undefined) return
      paragraph.data = {
        ...paragraph.data,
        hName: 'div',
        hProperties: { ...paragraph.data?.hProperties, ...embed },
      }
    })
  }
}
