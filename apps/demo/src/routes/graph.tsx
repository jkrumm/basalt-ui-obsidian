/**
 * Graph route — `VaultGraph` over the whole vault: every note a dot sized by its links, coloured and
 * shaped by its top folder. Hover lifts a note and its neighbours, a click opens the note, a drag on a note
 * moves it, a drag on empty ground pans and the wheel zooms; the settings button opens the search,
 * the folder and tag filters and the force sliders. The shell's crumb and the nav label name the page, so no heading sits above it.
 */
import { useMemo } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Card } from 'basalt-ui/ui/card'
import { Page } from 'basalt-ui/page'
import { VaultGraph, applyGraphOptions, useGraphOptions, useVault } from 'basalt-ui-obsidian'
import { graphFolders, graphOf } from 'basalt-ui-obsidian/core'
import { GraphSettings } from '../components/graph-settings'
import { useOpenNote } from '../lib/open-note'
import classes from '../components/graph-frame.module.css'

function GraphPage() {
  const { index } = useVault()
  const graph = useMemo(() => graphOf(index), [index])
  const folders = useMemo(() => graphFolders(graph), [graph])
  const controls = useGraphOptions()
  const applied = useMemo(
    () => applyGraphOptions(graph, controls.options),
    [graph, controls.options],
  )
  const openNote = useOpenNote()

  return (
    <Page>
      <div className={classes.page}>
        <Card flush>
          <div className={classes.stage}>
            <VaultGraph {...applied} folders={folders} onOpen={openNote} />
            <GraphSettings graph={graph} controls={controls} />
          </div>
        </Card>
      </div>
    </Page>
  )
}

export const Route = createFileRoute('/graph')({ component: GraphPage })
