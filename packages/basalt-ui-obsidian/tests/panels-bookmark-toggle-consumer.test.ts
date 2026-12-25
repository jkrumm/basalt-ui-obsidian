/**
 * A consumer build of BookmarkToggle. The package is side-effect free except for its CSS, and a bundler that
 * drops a bare import of a CSS module nothing uses shipped the star unstyled. This builds an app that imports
 * only BookmarkToggle with Vite, the consumer's bundler, and holds the star's rules in the emitted CSS.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'vite'

const PACKAGE = resolve(import.meta.dir, '..')
const DIST_INDEX = join(PACKAGE, 'dist', 'index.js')

// The app imports the package the way a consumer does, and only BookmarkToggle from it.
const ENTRY = `import { createElement } from 'react'
import { BookmarkToggle } from 'basalt-ui-obsidian'

export const star = createElement(BookmarkToggle, { path: 'a.md' })
`

// Whitespace-free, so the minifier's spacing does not matter to the assertions.
function compact(css: string): string {
  return css.replace(/\s+/g, '')
}

async function emittedCss(): Promise<string> {
  const app = await mkdtemp(join(tmpdir(), 'bookmark-toggle-consumer-'))
  try {
    await writeFile(join(app, 'main.ts'), ENTRY)
    const reactDir = dirname(require.resolve('react/package.json'))
    const reactDomDir = dirname(require.resolve('react-dom/package.json'))
    const output = await build({
      root: app,
      configFile: false,
      logLevel: 'silent',
      resolve: {
        alias: [
          { find: 'basalt-ui-obsidian', replacement: DIST_INDEX },
          { find: 'react-dom', replacement: reactDomDir },
          { find: 'react', replacement: reactDir },
        ],
        dedupe: ['react', 'react-dom'],
      },
      build: {
        write: false,
        minify: true,
        rollupOptions: { input: join(app, 'main.ts') },
      },
    })
    const outputs = Array.isArray(output) ? output : [output]
    return outputs
      .flatMap((o) => ('output' in o ? o.output : []))
      .flatMap((chunk) =>
        chunk.type === 'asset' && chunk.fileName.endsWith('.css') ? [String(chunk.source)] : [],
      )
      .join('\n')
  } finally {
    await rm(app, { recursive: true, force: true })
  }
}

describe('BookmarkToggle in a consumer build', () => {
  test('a Vite production build of an app that imports only BookmarkToggle emits its star rules', async () => {
    if (!existsSync(DIST_INDEX))
      throw new Error(`no ${DIST_INDEX}: run \`bun run build\` in the package first`)
    const css = compact(await emittedCss())

    expect(css).toContain('[data-favourite-toggle]{')
    expect(css).toMatch(/\[data-favourite-toggle\]\{[^}]*min-width:28px/)
    expect(css).toMatch(/\[data-favourite-toggle\]\{[^}]*min-height:28px/)
    expect(css).toMatch(
      /@media\(pointer:coarse\)\{\[data-favourite-toggle\]\{min-width:44px;min-height:44px\}\}/,
    )
  }, 60_000)
})
