/**
 * Graph route — `VaultGraph` over the whole vault: every note a dot sized by its links and coloured
 * by its top folder. Hover lifts a note and its neighbours, a click opens the note, drag pans and the
 * wheel zooms. The shell's crumb and the nav label name the page, so no heading sits above it.
 */
import { useMemo } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Card } from 'basalt-ui/ui/card'
import { Page } from 'basalt-ui/page'
import { VaultGraph, useVault } from 'basalt-ui-obsidian'
import { graphOf } from 'basalt-ui-obsidian/core'
import { useOpenNote } from '../lib/open-note'
import classes from '../components/graph-frame.module.css'

function GraphPage() {
  const { index } = useVault()
  const graph = useMemo(() => graphOf(index), [index])
  const openNote = useOpenNote()

  return (
    <Page>
      <div className={classes.page}>
        <Card flush>
          <VaultGraph graph={graph} onOpen={openNote} />
        </Card>
      </div>
    </Page>
  )
}

export const Route = createFileRoute('/graph')({ component: GraphPage })
