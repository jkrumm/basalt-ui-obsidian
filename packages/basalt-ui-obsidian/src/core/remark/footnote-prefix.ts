/**
 * `remarkFootnotePrefix` — puts a prefix on every footnote's identifier, so the ids of a body drawn
 * inside another (a note embed) do not collide with the ids of the body around it.
 */
import { visit } from 'unist-util-visit'
import type { Root } from 'mdast'

export function remarkFootnotePrefix({ prefix }: { readonly prefix: string }) {
  return (tree: Root): void => {
    visit(tree, (node) => {
      if (node.type !== 'footnoteReference' && node.type !== 'footnoteDefinition') return
      node.identifier = `${prefix}-${node.identifier}`
    })
  }
}
