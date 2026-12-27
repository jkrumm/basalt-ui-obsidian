/**
 * A line diff by longest common subsequence: what a note's revision changed against the one before.
 */

export type DiffLine = {
  readonly kind: 'same' | 'added' | 'removed'
  readonly text: string
}

/** A final newline ends the last line rather than opening an empty one. */
function lines(text: string): readonly string[] {
  return text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/)
}

/** The diff of two stretches with no line in common at either end. */
function diffMiddle(a: readonly string[], b: readonly string[]): DiffLine[] {
  const width = b.length + 1
  // `lengths[i * width + j]` is the longest common subsequence of `a.slice(i)` and `b.slice(j)`.
  const lengths = new Uint32Array((a.length + 1) * width)
  const at = (i: number, j: number): number => lengths[i * width + j] ?? 0
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }

  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const before = a[i]
    const after = b[j]
    if (before !== undefined && before === after) {
      out.push({ kind: 'same', text: before })
      i += 1
      j += 1
    } else if (before !== undefined && (after === undefined || at(i + 1, j) >= at(i, j + 1))) {
      out.push({ kind: 'removed', text: before })
      i += 1
    } else if (after !== undefined) {
      out.push({ kind: 'added', text: after })
      j += 1
    }
  }
  return out
}

/** The lines of `b` against `a`, in reading order; a changed line reads as removed, then added. */
export function diffLines(a: string, b: string): DiffLine[] {
  const before = lines(a)
  const after = lines(b)

  // The unchanged head and tail stay out of the table, which costs the product of what is left.
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1
  let tail = 0
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1
  }

  const same = (text: string): DiffLine => ({ kind: 'same', text })
  return [
    ...before.slice(0, head).map(same),
    ...diffMiddle(before.slice(head, before.length - tail), after.slice(head, after.length - tail)),
    ...before.slice(before.length - tail).map(same),
  ]
}

const MARKS: Record<DiffLine['kind'], string> = { same: ' ', added: '+', removed: '-' }

/** A hunk range: `0,0` for no lines, else from line 1 (the hunk holds the whole file). */
function span(count: number): string {
  return count === 0 ? '0,0' : `1,${count}`
}

/**
 * The lines as the one hunk of a `git diff` patch of `name`, the form basalt-ui's `DiffView` reads.
 * The hunk holds every line, so the view folds the unchanged stretches itself.
 */
export function unifiedPatch(name: string, lines: readonly DiffLine[]): string {
  const before = lines.filter((line) => line.kind !== 'added').length
  const after = lines.filter((line) => line.kind !== 'removed').length
  return [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    `@@ -${span(before)} +${span(after)} @@`,
    ...lines.map((line) => `${MARKS[line.kind]}${line.text}`),
    '',
  ].join('\n')
}
