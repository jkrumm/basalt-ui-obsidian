/** Two `make build`/`make refresh` runs share one staging folder; with-lock.sh makes them take turns. */
import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../scripts/with-lock.sh', import.meta.url))

test('a second run waits for the first', async () => {
  const root = mkdtempSync(join(tmpdir(), 'with-lock-'))
  const log = join(root, 'log')
  const body = `echo in >> '${log}'; sleep 0.3; echo out >> '${log}'`
  const run = () => Bun.spawn(['sh', SCRIPT, join(root, 'sub', 'lock'), 'sh', '-c', body]).exited

  expect(await Promise.all([run(), run()])).toEqual([0, 0])
  expect(readFileSync(log, 'utf8')).toBe('in\nout\nin\nout\n')
  rmSync(root, { recursive: true, force: true })
})
