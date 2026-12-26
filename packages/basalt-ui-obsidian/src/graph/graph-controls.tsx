/**
 * GraphControls — the settings of the note graph as a panel body: a title search, folder and tag
 * filters, and sliders for the depth of a local graph, the three forces, node size and link
 * thickness. It draws no frame of its own: the host puts it in a popover, a sheet or a sidebar.
 *
 * `useGraphOptions()` holds the choices (per device, one `persisted` key; the search text lives
 * only as long as the page) and `applyGraphOptions` turns them into the graph and the highlight
 * `VaultGraph` takes:
 *
 * ```tsx
 * const controls = useGraphOptions()
 * const applied = useMemo(() => applyGraphOptions(graph, controls.options), [graph, controls.options])
 * <VaultGraph {...applied} folders={graphFolders(graph)} onOpen={open} />
 * <GraphControls graph={graph} controls={controls} />
 * ```
 */
import { useMemo, useState } from 'react'
import { persisted, useControl } from 'basalt-ui'
import { ControlHome } from 'basalt-ui/controls'
import { Heading } from 'basalt-ui/page'
import { Button } from 'basalt-ui/ui/button'
import { Checkbox } from 'basalt-ui/ui/checkbox'
import { Input } from 'basalt-ui/ui/input'
import { ScrollArea } from 'basalt-ui/ui/scroll-area'
import { Slider } from 'basalt-ui/ui/slider'
import { filterGraph, findNodes, graphFolders } from '../core/graph.js'
import type { VaultGraph } from '../core/graph.js'
import type { VaultGraphProps } from './vault-graph.js'
import { FolderMark } from './folder-mark.js'
import { folderTone } from './folder-tone.js'
import classes from './graph-controls.module.css'

/** Every choice of the panel. */
export type GraphOptions = {
  /** Notes whose title contains it are highlighted; empty highlights none. Not kept between visits. */
  readonly query: string
  /** Top folders switched off (`''` is the vault root). A folder the vault gains later shows by default. */
  readonly hiddenFolders: readonly string[]
  /** Only notes with one of these tags, or a tag below one, show; none checked shows every note. */
  readonly tags: readonly string[]
  /** How many links out a local graph reaches, 1 to 5. */
  readonly depth: 1 | 2 | 3 | 4 | 5
  /** Forces, each 0 to 1 (0.5 is the default layout); see `GraphForces`. */
  readonly center: number
  readonly repel: number
  readonly link: number
  /** Multiplier of every node's radius. */
  readonly nodeSize: number
  /** Width of a link in pixels. */
  readonly linkWidth: number
}

type StoredGraphOptions = Omit<GraphOptions, 'query'>

export const DEFAULT_GRAPH_OPTIONS: GraphOptions = {
  query: '',
  hiddenFolders: [],
  tags: [],
  depth: 2,
  center: 0.5,
  repel: 0.5,
  link: 0.5,
  nodeSize: 1,
  linkWidth: 1,
}

const { query: _query, ...STORED_DEFAULTS } = DEFAULT_GRAPH_OPTIONS

const optionsStore = persisted<StoredGraphOptions>('basalt-ui-obsidian:graph-options', {
  version: 1,
  initial: STORED_DEFAULTS,
})

export type GraphOptionsHandle = {
  readonly options: GraphOptions
  /** Changes the listed choices and keeps the rest. */
  change(patch: Partial<GraphOptions>): void
  /** Back to the defaults, search included. */
  reset(): void
}

/** The panel's choices: persisted per device under `basalt-ui-obsidian:graph-options`, search aside. */
export function useGraphOptions(): GraphOptionsHandle {
  const [stored, setStored] = useControl(optionsStore)
  const [query, setQuery] = useState('')
  const options = useMemo<GraphOptions>(
    () => ({ ...STORED_DEFAULTS, ...stored, query }),
    [stored, query],
  )
  return {
    options,
    change({ query: nextQuery, ...rest }) {
      if (nextQuery !== undefined) setQuery(nextQuery)
      if (Object.keys(rest).length > 0) setStored((current) => ({ ...current, ...rest }))
    },
    reset() {
      setQuery('')
      optionsStore.reset()
    },
  }
}

/** What `applyGraphOptions` hands `VaultGraph`: spread it as props. */
export type AppliedGraphOptions = Pick<
  VaultGraphProps,
  'graph' | 'highlight' | 'forces' | 'nodeScale' | 'linkWidth'
>

/**
 * `graph` (the whole one) as the options show it, as props of `VaultGraph`: the graph with the
 * folders and tags that pass, the paths the search matches among them (no `highlight` with no
 * search), the forces, the node size and the link width. Memoise on `graph` and `options`. The
 * depth is not here: it is the `depth` prop, `options.depth`, of a local graph only.
 */
export function applyGraphOptions(graph: VaultGraph, options: GraphOptions): AppliedGraphOptions {
  const hidden = new Set(options.hiddenFolders)
  // A stored tag no note carries is left out of the filter (it stays stored), so it cannot empty the graph.
  const present = new Set(tagsOf(graph))
  const tags = options.tags.filter((tag) => present.has(tag))
  const narrowed = filterGraph(graph, {
    ...(hidden.size === 0 ? {} : { folders: graphFolders(graph).filter((f) => !hidden.has(f)) }),
    ...(tags.length === 0 ? {} : { tags }),
  })
  return {
    graph: narrowed,
    highlight:
      options.query.trim() === '' ? undefined : new Set(findNodes(narrowed, options.query)),
    forces: { center: options.center, repel: options.repel, link: options.link },
    nodeScale: options.nodeSize,
    linkWidth: options.linkWidth,
  }
}

/** Every tag of the graph and every tag above one (`a` for `a/b`), sorted. */
function tagsOf(graph: VaultGraph): readonly string[] {
  const found = new Set<string>()
  for (const node of graph.nodes) {
    for (const raw of node.tags ?? []) {
      const parts = (raw.startsWith('#') ? raw.slice(1) : raw).split('/')
      for (let n = 1; n <= parts.length; n++) found.add(parts.slice(0, n).join('/'))
    }
  }
  return [...found].toSorted()
}

function toggled(list: readonly string[], item: string, on: boolean): readonly string[] {
  const rest = list.filter((entry) => entry !== item)
  return on ? [...rest, item] : rest
}

type SettingProps = {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly onChange: (value: number) => void
  /** True: the change is applied while dragging; false: once, on release (a change that lays the graph out again). */
  readonly live?: boolean
}

/** A labelled slider. Held in a draft until release unless `live`. */
function Setting({ label, value, min, max, step, onChange, live = false }: SettingProps) {
  const [draft, setDraft] = useState<number | undefined>(undefined)
  return (
    <div className={classes.setting}>
      <span className={classes.settingLabel}>{label}</span>
      <ControlHome home="aside">
        <Slider
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={draft ?? value}
          showValue
          onValueChange={(next) => {
            if (live) onChange(next)
            else setDraft(next)
          }}
          onValueCommitted={(next) => {
            setDraft(undefined)
            if (!live) onChange(next)
          }}
        />
      </ControlHome>
    </div>
  )
}

export type GraphControlsProps = {
  /** The whole graph, unfiltered: its folders and tags are the rows, in the order colours are dealt. */
  readonly graph: VaultGraph
  /** From `useGraphOptions()`. */
  readonly controls: GraphOptionsHandle
  /** The graph is one note's neighbourhood: shows the depth slider. */
  readonly local?: boolean
  /** The folder order `VaultGraph` is given (`folders`), when it is not `graphFolders(graph)`. */
  readonly folders?: readonly string[]
  readonly className?: string
}

export function GraphControls({
  graph,
  controls,
  local = false,
  folders,
  className,
}: GraphControlsProps) {
  const { options, change, reset } = controls
  const order = graphFolders(graph, folders)
  const tags = tagsOf(graph)
  const hidden = new Set(options.hiddenFolders)

  return (
    <ControlHome home="aside">
      <div className={[classes.panel, className].filter(Boolean).join(' ')}>
        <Input
          type="search"
          size="sm"
          aria-label="Search titles"
          placeholder="Search titles"
          autoComplete="off"
          value={options.query}
          onChange={(event) => change({ query: event.target.value })}
        />

        <section className={classes.section} aria-label="Folders">
          <Heading level={3}>Folders</Heading>
          <ScrollArea className={classes.list}>
            {order.map((folder) => {
              return (
                <label key={folder} className={classes.row}>
                  <Checkbox
                    checked={!hidden.has(folder)}
                    onCheckedChange={(on) =>
                      change({ hiddenFolders: toggled(options.hiddenFolders, folder, !on) })
                    }
                  />
                  <FolderMark tone={folderTone(order, folder)} />
                  <span>{folder === '' ? 'Vault root' : folder}</span>
                </label>
              )
            })}
          </ScrollArea>
        </section>

        {tags.length === 0 ? null : (
          <section className={classes.section} aria-label="Tags">
            <Heading level={3}>Tags</Heading>
            <ScrollArea className={classes.list}>
              {tags.map((tag) => (
                <label key={tag} className={classes.row}>
                  <Checkbox
                    checked={options.tags.includes(tag)}
                    onCheckedChange={(on) => change({ tags: toggled(options.tags, tag, on) })}
                  />
                  <span>{tag}</span>
                </label>
              ))}
            </ScrollArea>
          </section>
        )}

        <div className={classes.section}>
          {local ? (
            <Setting
              label="Depth"
              value={options.depth}
              min={1}
              max={5}
              step={1}
              onChange={(depth) => change({ depth: depth as GraphOptions['depth'] })}
            />
          ) : null}
          <Setting
            label="Centre force"
            value={options.center}
            min={0}
            max={1}
            step={0.05}
            onChange={(center) => change({ center })}
          />
          <Setting
            label="Repel force"
            value={options.repel}
            min={0}
            max={1}
            step={0.05}
            onChange={(repel) => change({ repel })}
          />
          <Setting
            label="Link distance"
            value={options.link}
            min={0}
            max={1}
            step={0.05}
            onChange={(link) => change({ link })}
          />
          <Setting
            live
            label="Node size"
            value={options.nodeSize}
            min={0.5}
            max={2}
            step={0.1}
            onChange={(nodeSize) => change({ nodeSize })}
          />
          <Setting
            live
            label="Link thickness"
            value={options.linkWidth}
            min={0.5}
            max={4}
            step={0.25}
            onChange={(linkWidth) => change({ linkWidth })}
          />
        </div>

        <Button variant="ghost" size="sm" onClick={reset}>
          Reset
        </Button>
      </div>
    </ControlHome>
  )
}
