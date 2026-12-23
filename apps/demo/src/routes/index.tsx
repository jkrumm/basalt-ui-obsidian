/**
 * Vault index route — splits by size class rather than rendering the same panel everywhere, because
 * the desktop rail (`../components/sidebar-panels.tsx`) already carries the note tree PERMANENTLY
 * beside the content column. Rendering `VaultTreePanel` here too on desktop showed the identical tree
 * twice — narrow in the rail, wide in the content column. On a phone (`compact`) there is no rail
 * (the bottom bar is the only nav), so the tree stays here — it's the whole "Tree" tab reached from
 * the bar. Above `compact`, the content column's job is to be a landing surface instead, and
 * most-recently-edited notes is the one view that earns that slot the rail doesn't already own.
 */
import { createFileRoute } from '@tanstack/react-router'
import { Page, PageBar, useSizeClass } from 'basalt-ui/page'
import { VaultRecentPanel, VaultTreePanel } from 'basalt-ui-obsidian'

/** What the demo is, in one line, with a link to the repo. */
function DemoLine() {
  return (
    <p className="px-4 pt-2 text-sm text-muted-foreground">
      A demo of Basalt Obsidian on a sample vault.{' '}
      <a href="https://github.com/jkrumm/basalt-ui-obsidian" className="underline">
        Source on GitHub
      </a>
    </p>
  )
}

function IndexPage() {
  const compact = useSizeClass() === 'compact'
  if (compact) {
    return (
      <Page>
        <DemoLine />
        <VaultTreePanel />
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
