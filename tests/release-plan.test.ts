import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { plan } from '../scripts/release-plan.ts'

let repo = ''

function git(...args: string[]): void {
  const done = Bun.spawnSync(['git', '-C', repo, ...args], {
    stderr: 'pipe',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })
  if (done.exitCode !== 0) throw new Error(done.stderr.toString())
}

function commit(file: string, content: string, message: string): void {
  writeFileSync(join(repo, file), content)
  git('add', file)
  git('commit', '-q', '-m', message)
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'release-plan-'))
  git('init', '-q')
  mkdirSync(join(repo, 'packages/pkg'), { recursive: true })
  commit('packages/pkg/package.json', '{"name":"pkg"}', 'chore: add the package')
  git('tag', 'pkg@1.0.0')
  commit('packages/pkg/a.ts', 'a', 'fix: a\n\nquotes \u0001 here\n\nBREAKING CHANGE: a is gone')
  commit('packages/pkg/b.ts', 'b', 'feat: b')
})

afterAll(() => {
  rmSync(repo, { recursive: true, force: true })
})

describe('release plan', () => {
  test('a control character in a commit body does not hide a breaking change', () => {
    expect(plan(repo, 'pkg')).toMatchObject({ due: true, bump: 'major', version: '2.0.0' })
  })
})
