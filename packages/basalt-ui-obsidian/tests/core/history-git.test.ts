import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitNoteHistory } from '../../src/core/history-git.js'

// Inside a git hook, GIT_DIR and friends point every git call here at the real repository.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('GIT_')) delete process.env[key]
}

// The vault is a subfolder of the repository, as the sample vault is.
let repo: string
let vault: string

const FIRST = '# Note\n\nOne line.\nA second line that stays.\nA third line that stays.\n'

function git(...args: string[]): void {
  execFileSync(
    'git',
    [
      '-C',
      repo,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { stdio: 'pipe' },
  )
}

async function commit(file: string, text: string, subject: string): Promise<void> {
  await writeFile(join(vault, file), text)
  git('add', '-A')
  git('commit', '-m', subject)
}

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'history-git-'))
  vault = join(repo, 'vault')
  await mkdir(vault)
  git('init', '-q')
  await commit('Ernährung [1].md', FIRST, 'add the note')
  await commit('Ernährung [1].md', FIRST.replace('One', 'Two'), 'say two')
  await commit('Ernährung [1].md', FIRST.replace('One', 'Three'), 'say three')
})

afterAll(async () => {
  await rm(repo, { recursive: true, force: true })
})

describe('gitNoteHistory', () => {
  test('lists the revisions newest first, with subject, author and time', async () => {
    const revisions = await gitNoteHistory(vault).list('Ernährung [1].md')

    expect(revisions.map((revision) => revision.subject)).toEqual([
      'say three',
      'say two',
      'add the note',
    ])
    expect(revisions[0]?.author).toBe('Test')
    expect(revisions[0]?.at).toBeGreaterThan(Date.now() - 600_000)
  })

  test('reads the text of the oldest revision', async () => {
    const history = gitNoteHistory(vault)
    const oldest = (await history.list('Ernährung [1].md')).at(-1)

    expect(await history.read('Ernährung [1].md', oldest?.id ?? '')).toBe(FIRST)
  })

  test('reads no revision that is not in the note history', async () => {
    const history = gitNoteHistory(vault)

    await expect(history.read('Ernährung [1].md', 'HEAD')).rejects.toThrow('No revision HEAD')
    expect(await history.list('missing.md')).toEqual([])
  })

  test('a renamed note keeps its earlier revisions and reads them', async () => {
    git('mv', 'vault/Ernährung [1].md', 'vault/Renamed.md')
    git('commit', '-m', 'rename')
    const history = gitNoteHistory(vault)
    const revisions = await history.list('Renamed.md')

    expect(revisions.map((revision) => revision.subject)).toEqual([
      'rename',
      'say three',
      'say two',
      'add the note',
    ])
    expect(await history.read('Renamed.md', revisions.at(-1)?.id ?? '')).toBe(FIRST)
  })

  test('a subject that holds a control character keeps its revision', async () => {
    const marked = '# Marked\n\nA text no other note has.\n'
    await commit('Marked.md', marked, 'keep\u0001 this subject')
    const history = gitNoteHistory(vault)
    const revisions = await history.list('Marked.md')

    expect(revisions.map((revision) => revision.subject)).toEqual(['keep\u0001 this subject'])
    expect(await history.read('Marked.md', revisions[0]?.id ?? '')).toBe(marked)
  })
})
