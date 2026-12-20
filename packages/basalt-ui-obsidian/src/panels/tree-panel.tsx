/**
 * `VaultTreePanel` — `VaultNav` under one line saying how many notes the vault holds. The line is
 * informational only: a dead affordance (something that LOOKS tappable but does nothing) is worse
 * than a plainly inert line of text. Per-folder counts are the tree rows' own (`showCounts`, default
 * `true` here, default `false` on `VaultNav`), so the line does not say them a second time.
 */
import { useMemo } from 'react'
import { useVault } from '../context.js'
import { countNotes, VaultNav } from '../nav/vault-nav.js'
import classes from './panel.module.css'

export type VaultTreePanelProps = {
  readonly activePath?: string
  readonly onNavigate?: () => void
  readonly showCounts?: boolean
}

export function VaultTreePanel({ activePath, onNavigate, showCounts = true }: VaultTreePanelProps) {
  const { index } = useVault()
  // From the root's children, so root-level notes count too.
  const total = useMemo(
    () => (index.tree.children ?? []).reduce((sum, node) => sum + countNotes(node), 0),
    [index],
  )

  return (
    <div>
      <div className={classes.summary}>{`${total} note${total === 1 ? '' : 's'}`}</div>
      <VaultNav
        {...(activePath !== undefined && { activePath })}
        {...(onNavigate !== undefined && { onNavigate })}
        showCounts={showCounts}
      />
    </div>
  )
}
