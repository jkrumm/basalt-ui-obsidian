/**
 * `LinkPreview` — wraps a wikilink so the opening text of the note it names shows beside it: after
 * `delay` ms of pointer hover, at once on keyboard focus. It takes no click, so the link still
 * navigates. Leaving the link, blur and Escape close the panel.
 *
 * The panel is a controlled Popover anchored to the wrapper and drawn inside the wrapper's React
 * tree, so a pointer that moves onto the panel keeps it open. A pointer that cannot hover, or a touch,
 * never opens it on hover.
 */
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { Markdown } from 'basalt-ui/content'
import { Popover, PopoverContent } from 'basalt-ui/ui/popover'
import { ScrollArea } from 'basalt-ui/ui/scroll-area'

import { useVault } from '../context.js'
import { previewBody } from '../core/slice.js'
import classes from './link-preview.module.css'
import { NoEmbeds } from './note-embed.js'
import { useObsidianMarkdown } from './use-obsidian-markdown.js'

type Timer = ReturnType<typeof setTimeout>

function canHover(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches === true
}

/** The panel's text: the note's own Obsidian pipeline, with previews and embeds switched off inside it. */
function PreviewText({ path, text }: { readonly path: string; readonly text: string }) {
  const markdownProps = useObsidianMarkdown({ path, linkPreviews: false })
  const markdown = (
    // oxlint-disable-next-line basalt/untrusted-markdown -- the linked note is the owner's own vault text, as in NoteEmbed; no basalt-ui gap
    <Markdown {...markdownProps} contentTrust="trusted">
      {text}
    </Markdown>
  )
  return <NoEmbeds>{markdown}</NoEmbeds>
}

export type LinkPreviewProps = {
  /** Vault path of the note the link names. */
  readonly path: string
  /** The `#heading` or `#^id` the link names, without its `#`. */
  readonly anchor: string | undefined
  /** Milliseconds of pointer hover before the panel opens. */
  readonly delay: number
  /** The link, as the link renderer drew it. */
  readonly children: ReactNode
}

export function LinkPreview({ path, anchor, delay, children }: LinkPreviewProps) {
  const { index } = useVault()
  const note = index.byPath.get(path)
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLSpanElement>(null)
  const timer = useRef<Timer | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  if (note === undefined) return children

  const text = previewBody(note.body, anchor)

  function onPointerEnter(event: PointerEvent<HTMLSpanElement>) {
    if (event.pointerType === 'touch' || !canHover()) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), delay)
  }

  function onPointerLeave() {
    clearTimeout(timer.current)
    setOpen(false)
  }

  function onFocus() {
    clearTimeout(timer.current)
    setOpen(true)
  }

  function onBlur() {
    clearTimeout(timer.current)
    setOpen(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key === 'Escape') setOpen(false)
  }

  return (
    <span
      ref={wrapper}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      {children}
      <Popover open={open} onOpenChange={(next) => setOpen(next)}>
        <PopoverContent
          anchor={wrapper}
          aria-label={`Preview of ${note.title}`}
          initialFocus={false}
          finalFocus={false}
          className="w-88"
        >
          <div className={classes.title}>{note.title}</div>
          {text !== undefined && (
            <ScrollArea aria-label="Note text" className="max-h-72">
              <PreviewText path={path} text={text} />
            </ScrollArea>
          )}
        </PopoverContent>
      </Popover>
    </span>
  )
}
