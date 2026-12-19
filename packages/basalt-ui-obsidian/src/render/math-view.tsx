/**
 * `MathView` — draws one TeX expression as MathML. `temml` loads on first use (a note without math
 * never fetches it) and builds the `<math>` element straight into the span, so the output needs no
 * stylesheet and no string is parsed as HTML. Before `temml` has loaded, or if it fails to, the TeX
 * source stands in, so the formula is never lost.
 */
import { useEffect, useRef } from 'react'

import classes from './obsidian-components.module.css'

let temml: Promise<typeof import('temml').default> | undefined

function loadTemml(): Promise<typeof import('temml').default> {
  temml ??= import('temml').then((module) => module.default)
  return temml
}

export type MathViewProps = {
  readonly tex: string
  /** `true` for a display formula (`$$…$$`), `false` for one inside a line of text. */
  readonly block: boolean
}

export function MathView({ tex, block }: MathViewProps) {
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let current = true
    const target = ref.current
    if (target === null) return
    target.textContent = tex
    const draw = async (): Promise<void> => {
      try {
        const engine = await loadTemml()
        if (current) engine.render(tex, target, { displayMode: block, throwOnError: false })
      } catch {
        // A load or render failure leaves the TeX source in place.
      }
    }
    void draw()
    return () => {
      current = false
    }
  }, [tex, block])

  // The ref's contents belong to the effect above: React renders the element empty.
  return (
    <span
      ref={ref}
      data-math={block ? 'block' : 'inline'}
      className={block ? classes.mathBlock : undefined}
    />
  )
}
