/**
 * `useOpenNote` — a navigator from a vault path to its note page, through the same `hrefFor` the
 * links in a note use, so a graph click and a wikilink land on one URL.
 */
import { useNavigate } from '@tanstack/react-router'
import { useVault } from 'basalt-ui-obsidian'

export function useOpenNote(): (path: string) => void {
  const { index, hrefFor } = useVault()
  const navigate = useNavigate()

  return (path) => {
    const note = index.byPath.get(path)
    if (note === undefined) return
    void navigate({ to: hrefFor(note) as never })
  }
}
