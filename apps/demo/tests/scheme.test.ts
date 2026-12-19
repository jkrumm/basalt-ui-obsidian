/**
 * The demo follows the system colour scheme. Source-text checks, as `packages/basalt-ui-obsidian/tests/core/boundary.test.ts`
 * does for its rule: the scheme is set once in `src/main.tsx`, and the iOS status bar in
 * `vite.config.ts` must not be the light-on-dark style that assumes a dark page.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const demo = join(import.meta.dir, '..')
const read = (rel: string) => readFileSync(join(demo, rel), 'utf8')

describe('demo colour scheme', () => {
  test('BasaltProvider follows the system scheme, not a fixed dark one', () => {
    const main = read('src/main.tsx')
    expect(main).toContain('scheme="auto"')
    expect(main).not.toContain('scheme="dark"')
  })

  test('the iOS status bar is not the light-on-dark style', () => {
    expect(read('vite.config.ts')).not.toContain('black-translucent')
  })
})
