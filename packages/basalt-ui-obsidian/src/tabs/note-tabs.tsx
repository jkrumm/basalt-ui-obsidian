/**
 * `NoteTabs` — the open notes as basalt-ui's `DocumentTabs`, with back, forward and "reopen closed
 * tab" at the start. The strip closes, pins and reorders; this file only names the tabs and answers
 * it from `useNoteTabs`. Glyphs are inline SVG, so the package takes no icon library.
 */
import { inAppHref } from 'basalt-ui'
import { cn } from 'basalt-ui/core/cn'
import { Button } from 'basalt-ui/ui/button'
import { DocumentTabs } from 'basalt-ui/ui/document-tabs'
import type { DocumentTab } from 'basalt-ui/ui/document-tabs'
import { Tooltip } from 'basalt-ui/ui/tooltip'
import { tabPath } from '../core/tabs.js'
import type { NoteTab } from '../core/tabs.js'
import { useVault } from '../context.js'
import { useNoteTabs } from './use-note-tabs.js'
import type { UseNoteTabsOptions } from './use-note-tabs.js'

export type NoteTabsProps = UseNoteTabsOptions & {
  /** Layout only. */
  readonly className?: string
}

const GLYPHS = {
  back: 'M10 4l-4 4 4 4',
  forward: 'M6 4l4 4-4 4',
  reopen: 'M3.5 6.5h6a3 3 0 0 1 0 6H7M3.5 6.5L6 4M3.5 6.5L6 9',
} as const

function HistoryButton({
  label,
  glyph,
  disabled,
  onClick,
}: {
  readonly label: string
  readonly glyph: keyof typeof GLYPHS
  readonly disabled: boolean
  readonly onClick: () => void
}) {
  return (
    <Tooltip label={label}>
      <Button
        shape="icon"
        variant="ghost"
        size="sm"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        <svg viewBox="0 0 16 16" width={16} height={16} fill="none" aria-hidden="true">
          <path
            d={GLYPHS[glyph]}
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>
    </Tooltip>
  )
}

/** Nothing is drawn while there is no tab to show and none to reopen. */
export function NoteTabs({ className, ...options }: NoteTabsProps) {
  const { index, hrefFor } = useVault()
  const tabs = useNoteTabs(options)
  if (tabs.tabs.length === 0 && !tabs.canReopen) return null

  const item = (tab: NoteTab): DocumentTab => {
    const note = index.byPath.get(tabPath(tab))
    const href = note === undefined ? '' : hrefFor(note)
    return {
      id: tab.id,
      label: note?.title ?? tabPath(tab),
      pinned: tab.pinned,
      // A root-relative address makes the tab a link, so its menu offers the browser's new tab and
      // Copy link; any other `hrefFor` leaves it a plain tab.
      ...(href.startsWith('/') && !href.startsWith('//') && { href: inAppHref(href) }),
    }
  }

  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>
      <div className="flex shrink-0 items-center gap-2 pointer-coarse:gap-5">
        <HistoryButton label="Back" glyph="back" disabled={!tabs.canBack} onClick={tabs.back} />
        <HistoryButton
          label="Forward"
          glyph="forward"
          disabled={!tabs.canForward}
          onClick={tabs.forward}
        />
        <HistoryButton
          label="Reopen closed tab"
          glyph="reopen"
          disabled={!tabs.canReopen}
          onClick={tabs.reopen}
        />
      </div>
      <DocumentTabs
        label="Open notes"
        // Narrower than this a tab's title is cut at its start, so the strip takes its own line.
        className="min-w-64 flex-1"
        tabs={tabs.tabs.map(item)}
        activeId={tabs.activeId}
        onSelect={tabs.select}
        onClose={tabs.close}
        onMove={({ id, to }) => tabs.move(id, to)}
        onPin={tabs.pin}
        onCloseOthers={tabs.closeOthers}
      />
    </div>
  )
}
