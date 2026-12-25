/**
 * Frontmatter splitting + parsing. Splits a leading `---\n...\n---\n` block off a note's raw
 * content and parses it with `yaml`. Never throws: a missing/unterminated block, or a block that
 * fails to parse, both fall back to an empty frontmatter object rather than failing the read.
 */
import { parse as parseYaml } from 'yaml'

export type ParsedFrontmatter = {
  /** The raw text between the `---` delimiters; empty without a block. */
  readonly block: string
  readonly frontmatter: Readonly<Record<string, unknown>>
  readonly body: string
}

// `??` tries the empty block first: a greedy optional group would run to the next `---`.
const FRONTMATTER_RE = /^---\r?\n(?:([\s\S]*?)\r?\n)??---\r?\n?/

export function parseFrontmatter(content: string): ParsedFrontmatter {
  const match = FRONTMATTER_RE.exec(content)
  if (match === null) return { block: '', frontmatter: {}, body: content }

  const [full, block] = match
  if (full === undefined) return { block: '', frontmatter: {}, body: content }

  // The body is correctly split by the delimiters regardless of whether the YAML inside them
  // is valid — only the parsed frontmatter object falls back to `{}` on a YAML error.
  const body = content.slice(full.length)
  const rawBlock = block ?? ''

  try {
    const parsed: unknown = parseYaml(block ?? '')
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { block: rawBlock, frontmatter: {}, body }
    }
    return { block: rawBlock, frontmatter: parsed as Record<string, unknown>, body }
  } catch {
    return { block: rawBlock, frontmatter: {}, body }
  }
}

/**
 * Normalizes `frontmatter.tags` to a string array, tolerating both YAML shapes seen in real
 * vaults (a block list, and an inline `[a, b]` array) plus a bare string. Any other value, or a
 * missing key, becomes an empty array. Only non-empty strings and numbers are tags, without a
 * leading `#`. Does not mutate or otherwise touch `frontmatter` itself —
 * every other key is passed through completely untouched, unvalidated.
 */
export function normalizeTags(value: unknown): readonly string[] {
  const entries: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  return entries
    .filter(
      (entry): entry is string | number => typeof entry === 'string' || typeof entry === 'number',
    )
    .map((entry) => String(entry).trim().replace(/^#/, ''))
    .filter((entry) => entry !== '')
}
