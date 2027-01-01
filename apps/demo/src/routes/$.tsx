/**
 * Note route — matches any vault-relative slug via a splat param (`_splat`), since slugs contain
 * `/`, spaces, and umlauts (e.g. `Areas/Health/Ernährungsplan`) that a single dynamic segment can't
 * carry. `hrefFor` in `routes/__root.tsx` builds `/${note.slug}` verbatim to match this route.
 */
import { useEffect, useMemo } from 'react'
import { createFileRoute, useLocation } from '@tanstack/react-router'
import { Card } from 'basalt-ui/ui/card'
import { EmptyState, Page, PageBar, Section } from 'basalt-ui/page'
import {
  Backlinks,
  BaseEmbed,
  BookmarkToggle,
  NoteHistoryPanel,
  NoteView,
  VaultGraph,
  applyGraphOptions,
  recordNoteView,
  useGraphOptions,
  useVault,
} from 'basalt-ui-obsidian'
import { graphFolders, graphOf } from 'basalt-ui-obsidian/core'
import type { VaultNote } from 'basalt-ui-obsidian/core'
import { GraphSettings } from '../components/graph-settings'
import { useNoteHistory } from '../lib/note-history'
import { useOpenNote } from '../lib/open-note'
import { decodeSlugPath } from '../lib/slug-path'
import classes from '../components/graph-frame.module.css'

// The vault carries no language field, so `document.documentElement.lang` is inferred rather than
// read from data: a cheap German/English heuristic over the title + body, not a real language
// detector. Diacritics are a strong signal on their own; the stopword count catches German prose
// that happens to carry none (e.g. a title-only umlaut-free page). Good enough to fix `lang` for
// the vault's German notes (e.g. `Areas/Health/Ernährungsplan`) without a new dependency.
// The title `index.html` ships: read when this module loads, before any note has replaced it.
const DEFAULT_TITLE = document.title
const DEFAULT_LANG = 'en'

const GERMAN_STOPWORD_RE =
  /\b(und|der|die|das|nicht|mit|ist|für|auf|eine|ein|den|des|sich|auch)\b/gi

/** Density, not a raw count: an absolute threshold of 3 marked English notes German, because a
 * long note picks up three stray hits by chance — "die cast", a quoted German product name, an
 * umlaut in someone's surname. German prose runs far denser than that, so the ratio separates the
 * two cleanly where a count cannot. The floor keeps a two-word note from tripping on one hit. */
const GERMAN_MIN_RATIO = 0.04
const GERMAN_MIN_HITS = 5

function detectLang(note: VaultNote): 'de' | 'en' {
  // Code is stripped first: fenced blocks and inline spans carry identifiers, URLs and config keys
  // that match the stopword pattern without being prose in any language.
  const text = `${note.title} ${note.body}`.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
  const words = text.split(/\s+/).filter(Boolean).length
  if (words === 0) return DEFAULT_LANG
  const hits =
    (text.match(/[äöüßÄÖÜ]/g)?.length ?? 0) + (text.match(GERMAN_STOPWORD_RE)?.length ?? 0)
  return hits >= GERMAN_MIN_HITS && hits / words >= GERMAN_MIN_RATIO ? 'de' : 'en'
}

/** A `.base` file opened on its own: `this.file` is the base, `#View` picks the view. */
function BasePage({ path }: { readonly path: string }) {
  const hash = useLocation({ select: (location) => location.hash })
  const name = path.slice(path.lastIndexOf('/') + 1, -'.base'.length)

  useEffect(() => {
    document.title = `${name} — Vault`
    return () => {
      document.title = DEFAULT_TITLE
    }
  }, [name])

  return (
    <Page>
      <PageBar title={name} />
      <BaseEmbed path={path} view={decodeSlugPath(hash)} />
    </Page>
  )
}

function NotePage() {
  // oxlint-disable-next-line eslint/no-use-before-define -- TanStack's file-route pattern: `Route` is read at render, after the module has evaluated
  const { _splat: slug } = Route.useParams()
  const { index } = useVault()
  const note = slug !== undefined ? index.bySlug.get(slug) : undefined
  const graph = useMemo(() => graphOf(index), [index])
  const folders = useMemo(() => graphFolders(graph), [graph])
  const controls = useGraphOptions()
  const applied = useMemo(
    () => applyGraphOptions(graph, controls.options),
    [graph, controls.options],
  )
  const openNote = useOpenNote()
  const history = useNoteHistory(note?.path)

  // `document.title`/`lang` are global DOM state, not React-owned — set them imperatively on
  // mount/note-change and restore the app default on unmount (leaving the note route, e.g. back to
  // `/`) rather than leaving the last note's title/language stuck in the tab, the history entry,
  // and the iOS home-screen app switcher.
  useEffect(() => {
    if (!note) return
    document.title = `${note.title} — Vault`
    document.documentElement.lang = detectLang(note)
    return () => {
      document.title = DEFAULT_TITLE
      document.documentElement.lang = DEFAULT_LANG
    }
  }, [note])

  // Fills the Recent panel's "Viewed" tab (`VaultRecentPanel`, `useRecentlyViewed`) — one call per
  // note actually rendered, not per navigation attempt, so a 404'd slug never counts as a view.
  useEffect(() => {
    if (!note) return
    recordNoteView(note.path)
  }, [note])

  if (slug !== undefined && index.bases.has(slug)) return <BasePage path={slug} />

  if (!note) {
    return (
      <Page>
        <EmptyState title="Note not found" cause={`No note at "${slug ?? ''}".`} />
      </Page>
    )
  }

  const appendix = (
    <>
      <Backlinks path={note.path} />
      {history !== undefined && (
        // Keyed by note, so the next note's history starts closed too.
        <Section key={note.path} title="History" collapsible={{ defaultOpen: false }}>
          <NoteHistoryPanel path={note.path} history={history} />
        </Section>
      )}
      {graph.nodes.some((n) => n.path === note.path && n.degree > 0) && (
        <Section
          title={`Graph, ${controls.options.depth} ${controls.options.depth === 1 ? 'link' : 'links'} out`}
        >
          <div className={classes.note}>
            <Card flush>
              <div className={classes.stage}>
                <VaultGraph
                  {...applied}
                  folders={folders}
                  focus={note.path}
                  depth={controls.options.depth}
                  onOpen={openNote}
                />
                <GraphSettings graph={graph} controls={controls} local />
              </div>
            </Card>
          </div>
        </Section>
      )}
    </>
  )

  return (
    <Page>
      <NoteView note={note} header={<BookmarkToggle path={note.path} />} footer={appendix} />
    </Page>
  )
}

export const Route = createFileRoute('/$')({ component: NotePage })
