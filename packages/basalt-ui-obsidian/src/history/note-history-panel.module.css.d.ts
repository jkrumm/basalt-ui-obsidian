/**
 * Typed CSS-module declaration (hand-authored, same convention as `vault-nav.module.css.d.ts`) —
 * named string props, not an index signature, so dot access stays verbatim under
 * `noPropertyAccessFromIndexSignature`.
 */
declare const classes: {
  readonly root: string
  readonly views: string
  readonly diff: string
  readonly line: string
  readonly same: string
  readonly added: string
  readonly removed: string
  readonly marker: string
  readonly text: string
}
export default classes
