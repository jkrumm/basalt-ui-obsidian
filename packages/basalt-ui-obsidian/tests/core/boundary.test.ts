import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

// src/core is installed by servers with every React peer left out, so one stray import breaks them
// at runtime. This reads source text rather than dist: no build, and it names the offending file.

const PACKAGE_DIR = resolve(import.meta.dir, '../..')
const CORE_DIR = join(PACKAGE_DIR, 'src/core')

const manifest = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>
}
/** `mdast` is type-only; its package is the dev dependency `@types/mdast`. */
const ALLOWED = new Set([...Object.keys(manifest.dependencies), 'mdast'])

/** Strings are matched first and kept, so a `/*` inside a glob does not open a comment. */
const STRING_OR_COMMENT_RE =
  /('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*/g

const SPECIFIER_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g

function files(): string[] {
  return readdirSync(CORE_DIR, { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.tsx?$/.test(name),
  )
}

function specifiers(source: string): string[] {
  const code = source.replace(STRING_OR_COMMENT_RE, (_match, string?: string) => string ?? ' ')
  return Array.from(code.matchAll(SPECIFIER_RE), (match) => match[2] ?? '')
}

function isAllowed(file: string, specifier: string): boolean {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const target = relative(CORE_DIR, resolve(dirname(file), specifier))
    return target !== '..' && !target.startsWith(`..${sep}`)
  }
  if (specifier.startsWith('node:')) return true
  const segments = specifier.split('/')
  return ALLOWED.has(segments.slice(0, specifier.startsWith('@') ? 2 : 1).join('/'))
}

function violations(file: string, source: string): string[] {
  return specifiers(source)
    .filter((specifier) => !isAllowed(file, specifier))
    .map((specifier) => `${relative(CORE_DIR, file)} imports '${specifier}'`)
}

describe('the UI-free boundary of src/core', () => {
  test('src/core imports only its own files, its declared dependencies, mdast types and node: builtins', () => {
    const found = files().flatMap((name) => {
      const file = join(CORE_DIR, name)
      return violations(file, readFileSync(file, 'utf8'))
    })

    expect(found).toEqual([])
  })

  test('scans every file under src/core', () => {
    const scanned = files()

    expect(scanned.length).toBeGreaterThanOrEqual(20)
    for (const name of ['index.ts', 'remark/index.ts', 'search/index.ts']) {
      expect(scanned).toContain(name)
    }
  })

  test('flags react, react-dom and basalt-ui imports', () => {
    const file = join(CORE_DIR, 'x.ts')
    const imports = [
      "import { useState } from 'react'",
      "import type { X } from 'basalt-ui/content'",
      "const m = import('react-dom')",
    ]

    for (const line of imports) {
      expect(violations(file, line)).toHaveLength(1)
      expect(violations(file, `// ${line}`)).toEqual([])
      expect(violations(file, `/*\n * ${line}\n */`)).toEqual([])
    }
  })

  test('flags a relative import that leaves src/core', () => {
    const file = join(CORE_DIR, 'remark/x.ts')

    expect(violations(file, "import { useVault } from '../../context.js'")).toHaveLength(1)
    expect(violations(file, "import type { VaultNote } from '../types.js'")).toEqual([])
  })
})
