/**
 * The demo's `NoteHistory`: a read-only port over the baked `history.json`. A static site has no
 * repository to ask, and nothing to restore into.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { NoteHistory } from 'basalt-ui-obsidian/core'
import { historyQuery } from '../queries/vault'
import type { BakedHistory } from '../queries/vault'

function historyOver(baked: BakedHistory): NoteHistory {
  return {
    list: async (path) =>
      (baked[path] ?? []).map(({ id, at, subject }) => ({
        id,
        at,
        ...(subject !== undefined && { subject }),
      })),
    read: async (path, id) => {
      const revision = baked[path]?.find((candidate) => candidate.id === id)
      if (revision === undefined) throw new Error(`No revision ${id} of ${path}`)
      return revision.text
    },
  }
}

/** The history of the note at `path`, or nothing when the build baked none for it. */
export function useNoteHistory(path: string | undefined): NoteHistory | undefined {
  const { data } = useQuery(historyQuery())
  const history = useMemo(() => (data ? historyOver(data) : undefined), [data])
  return path !== undefined && data && Object.hasOwn(data, path) ? history : undefined
}
