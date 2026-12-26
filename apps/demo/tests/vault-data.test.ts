/**
 * `vaultData` reads commit times from the vault's own git history. A vault that is a subfolder of a
 * repo (as `sample-vault/` is) only matches its note paths when `git log` is asked for
 * `--relative` paths, so this builds exactly that layout and reads the emitted bundle back.
 *
 * Needs the package's built `dist/` (the plugin imports `basalt-ui-obsidian/core`), which `make check`
 * and CI build before the tests run.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vaultData } from '../vite-plugins/vault-data'

// Inside a git hook, GIT_DIR and friends point every git call here at the real repository.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('GIT_')) delete process.env[key]
}

const root = mkdtempSync(join(tmpdir(), 'vault-data-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const COMMITTED_AT = '2020-05-06T07:08:09Z'
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: COMMITTED_AT,
      GIT_COMMITTER_DATE: COMMITTED_AT,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })

type EmittedNote = { path: string; mtime: number; frontmatter: Record<string, unknown> }

async function emittedNotes(vaultDir: string): Promise<EmittedNote[]> {
  const emitted: { fileName: string; source: string }[] = []
  const plugin = vaultData({ vaultDir })
  const generateBundle = plugin.generateBundle as (this: unknown) => Promise<void>
  await generateBundle.call({
    emitFile: (file: { fileName: string; source: string }) => emitted.push(file),
  })
  const vault = emitted.find((file) => file.fileName === 'vault.json')
  return (JSON.parse(vault?.source ?? '{}') as { notes: EmittedNote[] }).notes
}

const SAMPLE_VAULT = fileURLToPath(new URL('../../../sample-vault', import.meta.url))

describe('vaultData', () => {
  test("a vault in a subfolder of a repo takes its notes' commit times from git", async () => {
    mkdirSync(join(root, 'nested', 'vault'), { recursive: true })
    writeFileSync(join(root, 'nested', 'vault', 'note.md'), '# Note\n\nA body.\n')
    git('init', '-q')
    git('add', '-A')
    git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'add')

    const notes = await emittedNotes(join(root, 'nested', 'vault'))
    expect(notes.map((note) => note.path)).toEqual(['note.md'])
    expect(notes[0]?.mtime).toBe(Date.parse(COMMITTED_AT))
  })

  test("with no vaultDir and no VAULT_DIR it reads the repo's sample-vault", async () => {
    const saved = process.env['VAULT_DIR']
    delete process.env['VAULT_DIR']
    try {
      const notes = await (async () => {
        const emitted: { fileName: string; source: string }[] = []
        const generateBundle = vaultData().generateBundle as (this: unknown) => Promise<void>
        await generateBundle.call({
          emitFile: (file: { fileName: string; source: string }) => emitted.push(file),
        })
        return (JSON.parse(emitted[0]?.source ?? '{}') as { notes: unknown[] }).notes
      })()
      expect(notes).toHaveLength(40)
    } finally {
      if (saved !== undefined) process.env['VAULT_DIR'] = saved
    }
  })

  test("the sample vault's notes take the time of their frontmatter date", async () => {
    const notes = await emittedNotes(SAMPLE_VAULT)
    expect(notes).toHaveLength(40)
    for (const note of notes) {
      expect(note.mtime, note.path).toBe(Date.parse(String(note.frontmatter['date'])))
    }
  })

  test('a vault that is not the sample keeps commit times, even with a date in its frontmatter', async () => {
    mkdirSync(join(root, 'dated'), { recursive: true })
    writeFileSync(join(root, 'dated', 'dated.md'), '---\ndate: 2019-01-01\n---\n\n# Dated\n')
    git('add', '-A')
    git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'dated')

    const notes = await emittedNotes(join(root, 'dated'))
    expect(notes.map((note) => note.path)).toEqual(['dated.md'])
    expect(notes[0]?.mtime).toBe(Date.parse(COMMITTED_AT))
  })
})
