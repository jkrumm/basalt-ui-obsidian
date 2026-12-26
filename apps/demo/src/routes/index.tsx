/**
 * Vault index route — splits by size class rather than rendering the same panel everywhere, because
 * the desktop rail (`../components/sidebar-panels.tsx`) already carries the note tree PERMANENTLY
 * beside the content column. Rendering `VaultTreePanel` here too on desktop showed the identical tree
 * twice — narrow in the rail, wide in the content column. On a phone (`compact`) there is no rail
 * (the bottom bar is the only nav), so the tree stays here — it's the whole "Tree" tab reached from
 * the bar. Above `compact`, the content column's job is to be a landing surface instead: the note
 * that carries `vault-home: true` in its frontmatter when the vault has one, else the most recently
 * edited notes, the one view the rail does not already own.
 */
import { createFileRoute } from '@tanstack/react-router'
import { Page, PageBar, useSizeClass } from 'basalt-ui/page'
import { NoteView, VaultRecentPanel, VaultTreePanel, useVault } from 'basalt-ui-obsidian'

/** The frontmatter key that picks the desktop home note. A key, not a path, so no vault has to be renamed. */
const HOME_KEY = 'vault-home'

/** What the demo is, in one line, with links to Basalt UI, Draw and the repo. */
function DemoLine() {
  return (
    <p className="px-4 pt-2 text-sm text-muted-foreground">
      A demo of Basalt Obsidian on a sample vault, built with{' '}
      <a href="https://basalt-ui.com" className="underline">
        Basalt UI
      </a>
      . For drawings, see{' '}
      <a href="https://draw.basalt-ui.com" className="underline">
        Draw
      </a>
      .{' '}
      <a href="https://github.com/jkrumm/basalt-ui-obsidian" className="underline">
        Source on GitHub
      </a>
    </p>
  )
}

function IndexPage() {
  const compact = useSizeClass() === 'compact'
  const { index } = useVault()
  if (compact) {
    return (
      <Page>
        <DemoLine />
        <VaultTreePanel />
      </Page>
    )
  }
  const home = index.notes.find((note) => note.frontmatter[HOME_KEY] === true)
  // A note's own page: no bar above it, as on every other note.
  if (home !== undefined) {
    return (
      <Page>
        <DemoLine />
        <NoteView note={home} />
      </Page>
    )
  }
  // Not the tree here, so not the tree's name either.
  return (
    <Page>
      <PageBar title="Home" />
      <DemoLine />
      <VaultRecentPanel />
    </Page>
  )
}

export const Route = createFileRoute('/')({ component: IndexPage })
