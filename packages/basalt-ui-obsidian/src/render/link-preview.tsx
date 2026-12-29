/**
 * `LinkPreview` — wraps a wikilink so the opening text of the note it names shows beside it: after
 * `delay` ms of pointer hover, at once on keyboard focus. It takes no click, so the link still
 * navigates. Leaving the link, blur and Escape close the panel.
 *
 * The text is the index's body, or what the host's `load` reads each time the panel opens.
 *
 * The panel is a controlled Popover anchored to the wrapper and drawn inside the wrapper's React
 * tree, so a pointer that moves onto the panel keeps it open. A pointer that cannot hover, or a touch,
 * never opens it on hover.
 */
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { Markdown } from 'basalt-ui/content'
import { Popover, PopoverContent } from 'basalt-ui/ui/popover'
import { EmptyState } from 'basalt-ui/page'
import { ScrollArea } from 'basalt-ui/ui/scroll-area'
import { Spinner } from 'basalt-ui/ui/skeleton'

import { causeOf } from '../cause-of.js'
import { useVault } from '../context.js'
import type { VaultNoteLoader } from '../context.js'
import { parseFrontmatter } from '../core/frontmatter.js'
import { previewBody } from '../core/slice.js'
import classes from './link-preview.module.css'
import { NoEmbeds, useNestedMarkdown } from './note-embed.js'

type Timer = ReturnType<typeof setTimeout>

function canHover(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches === true
}

/** The panel's text: the note's own Obsidian pipeline, with previews and embeds switched off inside it. */
function PreviewText({ path, text }: { readonly path: string; readonly text: string }) {
  const markdownProps = useNestedMarkdown({ path, linkPreviews: false })
  const markdown = (
    // oxlint-disable-next-line basalt/untrusted-markdown -- the linked note is the owner's own vault text, as in NoteEmbed; no basalt-ui gap
    <Markdown {...markdownProps} contentTrust="trusted">
      {text}
    </Markdown>
  )
  return <NoEmbeds>{markdown}</NoEmbeds>
}

/** The text under the title; no scroll box when the note has none to show. */
function PreviewScroll({
  path,
  text,
}: {
  readonly path: string
  readonly text: string | undefined
}) {
  if (text === undefined) return null
  return (
    <ScrollArea aria-label="Note text" className="max-h-72">
      <PreviewText path={path} text={text} />
    </ScrollArea>
  )
}

type Read = {
  readonly path: string
  readonly body: string | undefined
  readonly cause: string | undefined
}

type LoadedPreviewProps = {
  readonly path: string
  readonly anchor: string | undefined
  readonly title: string
  readonly load: VaultNoteLoader
  /** The index's own opening text, shown until the loader answers and when it fails. */
  readonly fallback: string | undefined
}

/** Mounted only while the panel is open, so each opening reads the note again. */
function LoadedPreview({ path, anchor, title, load, fallback }: LoadedPreviewProps) {
  const [read, setRead] = useState<Read>()

  useEffect(() => {
    let current = true
    const settle = (body: string | undefined, cause: string | undefined): void => {
      if (current) setRead({ path, body, cause })
    }
    void load(path).then(
      (text) => settle(parseFrontmatter(text).body, undefined),
      (error: unknown) => settle(undefined, causeOf(error)),
    )
    return () => {
      current = false
    }
  }, [load, path])

  const settled = read?.path === path ? read : undefined
  if (settled?.body !== undefined) {
    return <PreviewScroll path={path} text={previewBody(settled.body, anchor, title)} />
  }
  if (fallback !== undefined) return <PreviewScroll path={path} text={fallback} />
  if (settled === undefined) return <Spinner />
  return <EmptyState tier="section" title="Preview failed to load" cause={settled.cause ?? ''} />
}

type PreviewProps = {
  readonly path: string
  readonly anchor: string | undefined
  readonly load: VaultNoteLoader | undefined
  readonly note: { readonly title: string; readonly body: string }
}

/** The panel's content, mounted with the panel: a closed link never cuts its note's text. */
function Preview({ path, anchor, load, note }: PreviewProps) {
  const text = previewBody(note.body, anchor, note.title)
  return load === undefined ? (
    <PreviewScroll path={path} text={text} />
  ) : (
    <LoadedPreview path={path} anchor={anchor} title={note.title} load={load} fallback={text} />
  )
}

export type LinkPreviewProps = {
  /** Vault path of the note the link names. */
  readonly path: string
  /** The `#heading` or `#^id` the link names, without its `#`. */
  readonly anchor: string | undefined
  /** Milliseconds of pointer hover before the panel opens. */
  readonly delay: number
  /** Reads the note's text when the panel opens; without it the index's body is shown. */
  readonly load: VaultNoteLoader | undefined
  /** The link, as the link renderer drew it. */
  readonly children: ReactNode
}

export function LinkPreview({ path, anchor, delay, load, children }: LinkPreviewProps) {
  const { index } = useVault()
  const note = index.byPath.get(path)
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLSpanElement>(null)
  const timer = useRef<Timer | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  if (note === undefined) return children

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
          <Preview path={path} anchor={anchor} load={load} note={note} />
        </PopoverContent>
      </Popover>
    </span>
  )
}
