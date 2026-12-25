/**
 * `NoteHistory` over the git repository a vault lives in. Paths are relative to the vault, which may
 * be a subfolder of the repository; a commit outside the vault is not part of a note's history.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { NoteHistory, Revision } from './history.js'

const execFileAsync = promisify(execFile)

const MAX_OUTPUT = 128 * 1024 * 1024

/** Opens each commit's header line. Git cannot hold a NUL in a commit message, so no subject holds one. */
const COMMIT_MARK = '\u0000'

/** A revision and the note's vault-relative path in it, which a rename changes. */
type Entry = { readonly revision: Revision; readonly path: string }

function parseEntry(block: string): Entry | undefined {
  const [header = '', ...rest] = block.split('\n')
  const [id = '', seconds = '', author = '', ...subject] = header.split('\t')
  // `M<TAB>path`, or `R087<TAB>old<TAB>new` for a rename: the last field is the path in this commit.
  const change = rest.find((line) => line !== '')?.split('\t')
  const path = change?.at(-1)
  if (id === '' || path === undefined || change?.[0] === 'D') return undefined

  const title = subject.join('\t')
  return {
    path,
    revision: {
      id,
      at: Number(seconds) * 1000,
      ...(title !== '' && { subject: title }),
      ...(author !== '' && { author }),
    },
  }
}

export function gitNoteHistory(vaultDir: string): NoteHistory {
  async function git(args: readonly string[]): Promise<string> {
    const { stdout } = await execFileAsync(
      'git',
      // Literal pathspecs: a note named `a [1].md` or `:x.md` is a path, not a pattern.
      ['-C', vaultDir, '--literal-pathspecs', '-c', 'core.quotePath=false', ...args],
      { maxBuffer: MAX_OUTPUT },
    )
    return stdout
  }

  async function entries(path: string): Promise<readonly Entry[]> {
    const output = await git([
      'log',
      '--follow',
      '--no-merges',
      '--relative',
      '--name-status',
      '--pretty=format:%x00%H%x09%ct%x09%an%x09%s',
      '--',
      path,
    ])
    return output
      .split(COMMIT_MARK)
      .map(parseEntry)
      .filter((entry) => entry !== undefined)
  }

  return {
    async list(path) {
      return (await entries(path)).map((entry) => entry.revision)
    },
    async read(path, id) {
      // Only an id that `list` returns for this path is read, so a caller's input never reaches git
      // as a revision or a path of its own.
      const entry = (await entries(path)).find((candidate) => candidate.revision.id === id)
      if (entry === undefined) throw new Error(`No revision ${id} of ${path}`)
      return git(['show', `${entry.revision.id}:./${entry.path}`])
    },
  }
}
