/**
 * `make refresh` after a note edit rewrites only the vault's files, and the site it leaves must be
 * the one a full build would. Real builds over a copy of `sample-vault/`, into a temp folder.
 *
 * The make calls below redirect the site's folders but not the package build: `deps` builds
 * packages/basalt-ui-obsidian/dist in the real repo, and its stamp in node_modules is the real one.
 * So the test forgets those stamps first (as `typegen` does), and the next `make build` rebuilds.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('../../..', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'refresh-data-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const vault = join(root, 'vault')
const dist = join(root, 'dist')
const DATA = ['vault.json', 'search-index.json', 'build-id.txt', 'commit.txt', 'sw.js']

// Without the outer make's flags, a git hook's variables and the switches that change a build
// (`bun test` sets NODE_ENV=test, which makes Vite write a development worker).
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !/^(MAKE|MFLAGS|GIT_|VAULT_|NODE_ENV$)/.test(name),
  ),
)

const REPO_STAMP = join(REPO, 'node_modules', '.brain-web-refresh')

// The package dist the test's builds write is the real one; its stamps vouch for it, so drop them.
function forgetRealStamps() {
  for (const name of ['install', 'packages']) rmSync(join(REPO_STAMP, name), { force: true })
}

function make(target: string): string {
  const vars = {
    VAULT_DIR: vault,
    DIST: dist,
    STAGE: join(root, 'stage'),
    STAMP: join(root, 'stamp'),
  }
  const args = Object.entries(vars).map(([name, value]) => `${name}=${value}`)
  const run = spawnSync('make', [target, ...args], { cwd: REPO, env, encoding: 'utf8' })
  expect(run.status, run.stdout + run.stderr).toBe(0)
  return run.stdout
}

function refreshScript(from: string, extra: Record<string, string> = {}) {
  const stage = join(root, 'refused')
  const run = spawnSync('node', ['apps/demo/scripts/refresh-data.ts', from, stage], {
    cwd: REPO,
    env: { ...env, VAULT_DIR: vault, ...extra },
    encoding: 'utf8',
  })
  return { status: run.status, stderr: run.stderr, staged: existsSync(stage) }
}

const read = () =>
  Object.fromEntries(DATA.map((name) => [name, readFileSync(join(dist, name), 'utf8')]))

describe('make refresh', () => {
  test('after a note edit leaves what a full build would', () => {
    forgetRealStamps()
    cpSync(join(REPO, 'sample-vault'), vault, { recursive: true, preserveTimestamps: true })
    expect(make('refresh')).toContain('full build: ')
    const before = read()

    const note = readdirSync(vault, { recursive: true, encoding: 'utf8' }).find((path) =>
      path.endsWith('.md'),
    )
    appendFileSync(join(vault, note ?? ''), '\nA sentence about quokkas.\n')

    expect(make('refresh')).toContain('data refresh: ')
    const refreshed = read()
    const files = readdirSync(dist, { recursive: true }).toSorted()
    expect(refreshed['vault.json']).toContain('quokkas')
    for (const name of ['vault.json', 'search-index.json', 'build-id.txt', 'sw.js']) {
      expect(refreshed[name] === before[name], name).toBe(false)
    }

    make('build')
    const rebuilt = read()
    for (const name of DATA) expect(refreshed[name] === rebuilt[name], name).toBe(true)
    expect(files).toEqual(readdirSync(dist, { recursive: true }).toSorted())
  }, 300_000)

  test('a precache list that does not match the built files or the vault is refused', () => {
    // The repo's own sample vault: a history is only read from a git repo.
    const withHistory = { VAULT_HISTORY: '1', VAULT_DIR: join(REPO, 'sample-vault') }
    expect(refreshScript(dist, withHistory)).toEqual({
      status: 1,
      stderr: expect.stringContaining('history.json'),
      staged: false,
    })

    const broken = join(root, 'broken')
    cpSync(dist, broken, { recursive: true })
    writeFileSync(join(broken, 'index.html'), 'another page')
    expect(refreshScript(broken)).toEqual({
      status: 1,
      stderr: expect.stringContaining('index.html'),
      staged: false,
    })

    const worker = readFileSync(join(dist, 'sw.js'), 'utf8')
    writeFileSync(
      join(broken, 'sw.js'),
      worker.replace('{url:"vault.json",', '{ url:"vault.json",'),
    )
    expect(refreshScript(broken)).toEqual({
      status: 1,
      stderr: expect.stringContaining('precache entries'),
      staged: false,
    })
  }, 60_000)
})
