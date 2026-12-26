/**
 * `NoteHistoryPanel` — one note's revisions as basalt-ui's `RevisionList`, and the selected one below
 * it: its changed lines against the next older revision, its difference to the current text, or its
 * text as the note renders. It reads
 * through the `NoteHistory` port and writes nothing; restoring is the host's `onRestore`.
 *
 * The line diff is this directory's own surface (listed under `bespoke` in `.basalt/manifest.json`):
 * basalt-ui has no diff view.
 */
import { useCallback, useEffect, useState } from 'react'
import { Markdown } from 'basalt-ui/content'
import { cn } from 'basalt-ui/core/cn'
import { EmptyState } from 'basalt-ui/page'
import { RevisionList } from 'basalt-ui/ui/document-list'
import { Segmented } from 'basalt-ui/ui/segmented'
import { Spinner } from 'basalt-ui/ui/skeleton'
import { causeOf } from '../cause-of.js'
import { diffLines } from '../core/diff.js'
import type { DiffLine } from '../core/diff.js'
import { parseFrontmatter } from '../core/frontmatter.js'
import type { NoteHistory, Revision } from '../core/history.js'
import { stripComments } from '../core/slice.js'
import { EmbedRoot } from '../render/note-embed.js'
import { useObsidianMarkdown } from '../render/use-obsidian-markdown.js'
import classes from './note-history-panel.module.css'

export type NoteHistoryPanelProps = {
  /** Vault-relative path of the note. */
  readonly path: string
  /** Keep it stable: a new identity reads the history again. */
  readonly history: NoteHistory
  /** Draws a Restore button for the selected revision; it gets the revision's id and whole text. */
  readonly onRestore?: (id: string, text: string) => void
  /**
   * The note's whole file text as it is now, for the "Against current" view. Default: the newest
   * revision, which misses what is not yet saved as one.
   */
  readonly currentText?: string
}

type Loaded<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly cause: string }
  | { readonly status: 'ready'; readonly value: T }

const LOADING = { status: 'loading' } as const

/** What `load` resolves to; `loading` until the current one settles, so an old result never shows. */
function useLoaded<T>(load: () => Promise<T>): Loaded<T> {
  const [settled, setSettled] = useState<{ load: () => Promise<T>; result: Loaded<T> }>()
  useEffect(() => {
    let current = true
    const settle = (result: Loaded<T>): void => {
      if (current) setSettled({ load, result })
    }
    void load().then(
      (value) => settle({ status: 'ready', value }),
      (error: unknown) => settle({ status: 'failed', cause: causeOf(error) }),
    )
    return () => {
      current = false
    }
  }, [load])
  return settled?.load === load ? settled.result : LOADING
}

function Failed({ title, cause }: { readonly title: string; readonly cause: string }) {
  return <EmptyState tier="section" title={title} cause={cause} />
}

const MARKERS: Record<DiffLine['kind'], string> = { same: ' ', added: '+', removed: '-' }
const LINE_ELEMENTS = { same: 'span', added: 'ins', removed: 'del' } as const

type ChangesProps = {
  readonly before: string
  readonly after: string
  /** What to say when no line differs. */
  readonly unchanged: string
}

function Changes({ before, after, unchanged }: ChangesProps) {
  const lines = diffLines(before, after)
  if (lines.every((line) => line.kind === 'same')) {
    return <EmptyState tier="section" cause={unchanged} />
  }
  return (
    <ul className={classes.diff} aria-label="Changes">
      {lines.map((line, position) => {
        const Text = LINE_ELEMENTS[line.kind]
        // A diff is a fixed list: a line has no identity but its position.
        return (
          <li key={position} className={cn(classes.line, classes[line.kind])}>
            <span className={classes.marker}>{MARKERS[line.kind]}</span>
            <Text className={classes.text}>{line.text}</Text>
          </li>
        )
      })}
    </ul>
  )
}

/** The revision as the note view draws a body: frontmatter and comments left out. */
function RevisionText({ path, text }: { readonly path: string; readonly text: string }) {
  const markdownProps = useObsidianMarkdown({ path })
  return (
    <EmbedRoot path={path}>
      {/* oxlint-disable-next-line basalt/untrusted-markdown -- an earlier text of the owner's own note, as in NoteView; no basalt-ui gap */}
      <Markdown {...markdownProps} contentTrust="trusted">
        {stripComments(parseFrontmatter(text).body)}
      </Markdown>
    </EmbedRoot>
  )
}

type AgainstNewestProps = {
  readonly path: string
  readonly history: NoteHistory
  /** The selected revision's text. */
  readonly text: string
  readonly newestId: string
}

/** What changed from the selected revision to the note's current text. */
function CurrentChanges({ text, current }: { readonly text: string; readonly current: string }) {
  return (
    <Changes before={text} after={current} unchanged="No line differs from the current text." />
  )
}

/** The current text is the newest revision's when the host gives none. */
function AgainstNewest({ path, history, text, newestId }: AgainstNewestProps) {
  const load = useCallback(() => history.read(path, newestId), [history, path, newestId])
  const current = useLoaded(load)

  if (current.status === 'loading') return <Spinner />
  if (current.status === 'failed') {
    return <Failed title="Current text failed to load" cause={current.cause} />
  }
  return <CurrentChanges text={text} current={current.value} />
}

type View = 'changes' | 'current' | 'text'
const VIEWS = [
  { label: 'Changes', value: 'changes' },
  { label: 'Against current', value: 'current' },
  { label: 'Text', value: 'text' },
] as const

type SelectedProps = {
  readonly path: string
  readonly history: NoteHistory
  readonly id: string
  /** The next older revision; none for the oldest one listed. */
  readonly olderId: string | undefined
  readonly newestId: string
  readonly currentText: string | undefined
  readonly view: View
}

function Selected({ path, history, id, olderId, newestId, currentText, view }: SelectedProps) {
  const load = useCallback(
    () =>
      Promise.all([
        history.read(path, id),
        olderId === undefined ? undefined : history.read(path, olderId),
      ]),
    [history, path, id, olderId],
  )
  const texts = useLoaded(load)

  if (texts.status === 'loading') return <Spinner />
  if (texts.status === 'failed') {
    return <Failed title="Revision failed to load" cause={texts.cause} />
  }
  const [text, older] = texts.value
  if (view === 'text') return <RevisionText path={path} text={text} />
  if (view === 'current') {
    // A text the host already holds is compared at once, with no loading state.
    return currentText === undefined ? (
      <AgainstNewest path={path} history={history} text={text} newestId={newestId} />
    ) : (
      <CurrentChanges text={text} current={currentText} />
    )
  }
  if (older === undefined) {
    return <EmptyState tier="section" cause="No earlier revision is listed to compare with." />
  }
  return (
    <Changes
      before={older}
      after={text}
      unchanged="No line of the note changed in this revision."
    />
  )
}

function Panel({ path, history, onRestore, currentText }: NoteHistoryPanelProps) {
  const load = useCallback(() => history.list(path), [history, path])
  const revisions = useLoaded<readonly Revision[]>(load)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<View>('changes')
  const [restoreCause, setRestoreCause] = useState<string>()

  if (revisions.status === 'loading') return <Spinner />
  if (revisions.status === 'failed') {
    return <Failed title="History failed to load" cause={revisions.cause} />
  }
  const list = revisions.value
  if (list.length === 0) {
    return (
      <EmptyState
        tier="section"
        title="No history"
        cause="No revision of this note is saved yet."
      />
    )
  }

  const position = list.findIndex((revision) => revision.id === selectedId)
  const selected = list[position]
  const newestId = list[0]?.id ?? ''
  const select = (id: string): void => {
    setSelectedId(id)
    setRestoreCause(undefined)
  }
  const restore = (id: string): void => {
    setRestoreCause(undefined)
    void history.read(path, id).then(
      (text) => onRestore?.(id, text),
      (error: unknown) => setRestoreCause(causeOf(error)),
    )
  }

  return (
    <div className={classes.root}>
      <RevisionList
        label="Revisions"
        revisions={list.map((revision, index) => ({
          id: revision.id,
          at: revision.at,
          author: revision.author,
          summary: revision.subject,
          // The newest is what the note holds now: there is nothing to restore it over.
          current: index === 0,
        }))}
        selectedId={selectedId}
        onSelect={select}
        {...(onRestore !== undefined && { onRestore: restore })}
      />
      {restoreCause !== undefined && <Failed title="Restore failed" cause={restoreCause} />}
      {selected !== undefined && (
        <>
          <div className={classes.views}>
            {/* oxlint-disable-next-line basalt/control-home -- a panel-local two-way view switch; no field store owns it; no basalt-ui gap */}
            <Segmented<View>
              size="sm"
              aria-label="Revision view"
              value={view}
              onValueChange={setView}
              options={VIEWS}
            />
          </div>
          <Selected
            path={path}
            history={history}
            id={selected.id}
            olderId={list[position + 1]?.id}
            newestId={newestId}
            currentText={currentText}
            view={view}
          />
        </>
      )}
    </div>
  )
}

/** A new note starts with no revision selected. */
export function NoteHistoryPanel(props: NoteHistoryPanelProps) {
  return <Panel key={props.path} {...props} />
}
