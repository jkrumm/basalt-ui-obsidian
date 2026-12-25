/** ATX heading extraction (`# text` through `###### text`), skipping fenced code blocks. */
import { headingText, SlugTracker } from './slug.js'
import { fenceTracker } from './text-utils.js'
import type { VaultHeading } from './types.js'

// CommonMark's optional closing sequence must be preceded by WHITESPACE (`## Foo ##`). The looser
// `\s*#*\s*$` also ate a hash that is part of the text — `# Learning C#` extracted `Learning C`,
// which then corrupted the slug and silently broke `[[Note#Learning C#]]` anchor resolution.
export const HEADING_RE = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/

export function extractHeadings(body: string): VaultHeading[] {
  const tracker = new SlugTracker()
  const headings: VaultHeading[] = []
  const fenced = fenceTracker()

  for (const line of body.split('\n')) {
    if (fenced(line)) continue

    const match = HEADING_RE.exec(line)
    if (match === null) continue

    const [, hashes, text] = match
    if (hashes === undefined || text === undefined) continue

    headings.push({ depth: hashes.length, text, slug: tracker.slug(headingText(text)) })
  }

  return headings
}
