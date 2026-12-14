/**
 * `useRecentlyViewed` / `recordNoteView` — the "recently viewed notes" log, newest-first, deduped by
 * path, capped at 100 entries. One `persisted` store: a view recorded in this tab reaches every mounted
 * reader, and another tab's write reaches them through the store's storage listener. A list an earlier
 * version wrote as raw JSON under the same key is read until the first write.
 */
import { persisted, useControl } from 'basalt-ui'

const STORAGE_KEY = 'basalt-ui-obsidian:recent-views'
const MAX_ENTRIES = 100

export type RecentView = {
  readonly path: string
  /** Epoch ms of the view. */
  readonly at: number
}

function isRecentView(value: unknown): value is RecentView {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as RecentView).path === 'string' &&
    Number.isFinite((value as RecentView).at)
  )
}

/** Malformed JSON reads as empty; an oversized list is capped here too, as a write caps it. */
function parseRecent(raw: string): readonly RecentView[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isRecentView).slice(0, MAX_ENTRIES) : []
  } catch {
    return []
  }
}

const recentStore = persisted<readonly RecentView[]>(STORAGE_KEY, {
  version: 1,
  initial: [],
  legacy: { key: STORAGE_KEY, parse: parseRecent },
})

/** Records a view of `path`: moves it to the front with a fresh `at`, capped at 100 entries. Plain
 * function, not a hook: a note view happens in a click handler, not during render. */
export function recordNoteView(path: string): void {
  recentStore.set((current) =>
    [{ path, at: Date.now() }, ...current.filter((entry) => entry.path !== path)].slice(
      0,
      MAX_ENTRIES,
    ),
  )
}

/** Newest-first `{ path, at }` list. */
export function useRecentlyViewed(): readonly RecentView[] {
  const [views] = useControl(recentStore)
  return views
}
