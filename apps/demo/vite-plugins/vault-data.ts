/**
 * `vaultData` — reads an Obsidian vault directory at build/dev time and serves it to the browser
 * as two fetchable static JSON assets: the `VaultBundle` (`vault.json`) and a serialized MiniSearch
 * index (`search-index.json`). With `VAULT_HISTORY=1` a third, `history.json`, carries the newest
 * revisions of every note the vault's git history holds two or more of; off by default, so a large
 * vault's build stays small and no older text is published unasked. The browser has no filesystem, so this is the only place `readVault`
 * ever runs.
 *
 * Fetchable static JSON (not a virtual module) on purpose: the service worker can precache it
 * alongside the app shell, and refreshing vault content after a re-crawl only needs these files and
 * their precache revisions rewritten (`scripts/refresh-data.ts`, behind `make refresh`) — not a
 * rebuild of the JS bundle the way a virtual-module import would.
 *
 * Dev: served from an in-memory middleware. Build: emitted via `generateBundle`.
 *
 * Which vault: `vaultDir` option, else the `VAULT_DIR` env var, else the authored `sample-vault/`
 * at the repo root, so a fresh clone builds and serves a demo with nothing configured.
 *
 * Invalidation: the vault is read once per plugin instance and cached for its lifetime. Vite
 * creates a fresh plugin instance every time the dev server (re)starts, so a restart re-reads the
 * vault from disk — that is the "invalidate on restart" story. There is no file watcher: watching
 * hundreds of markdown files for a personal vault that changes a few times a day isn't worth the
 * complexity here, and a `readVault` pass is cheap enough (~750 KB of markdown) that "restart to
 * refresh" is the right tradeoff for a demo app.
 */
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gitNoteHistory, readVault } from 'basalt-ui-obsidian/core'
import {
  buildSearchIndex,
  serializeSearchIndex,
  toVaultBundle,
} from 'basalt-ui-obsidian/core/search'
import type { Plugin } from 'vite'

const execFileAsync = promisify(execFile)

// The authored sample vault in this repo. A relative URL, never an absolute path: a hardcoded path
// leaks a username and directory layout into git (see rules/security.md).
const SAMPLE_VAULT_DIR = fileURLToPath(new URL('../../../sample-vault', import.meta.url))

const VAULT_ASSET_NAME = 'vault.json'
const SEARCH_ASSET_NAME = 'search-index.json'
const HISTORY_ASSET_NAME = 'history.json'

/** Every file a build may emit from the vault; `history.json` only with `VAULT_HISTORY=1`. */
export const VAULT_ASSET_NAMES = [VAULT_ASSET_NAME, SEARCH_ASSET_NAME, HISTORY_ASSET_NAME] as const

/** The largest file the service worker precaches; a build over it fails. */
export const MAX_PRECACHE_BYTES = 32 * 1024 * 1024

const HISTORY_REVISIONS = 5
/** Notes read at once: each revision is a git process. */
const HISTORY_BATCH = 8

type VaultData = {
  /** File name -> JSON body, each served in dev and emitted by the build. */
  readonly assets: ReadonlyMap<string, string>
}

/** A git timestamp line from `--pretty=format:%ct` — seconds since the epoch, on its own line. */
const GIT_TIMESTAMP_LINE = /^\d{9,}$/

/**
 * Vault-relative path -> the commit time of the newest commit that touched it, in epoch ms.
 *
 * `VaultNote.mtime` is the filesystem mtime, which is the wrong clock for a "Recent" surface on a
 * git-backed vault: this vault is cloned and pulled by a sync agent, so every file's mtime is the
 * moment that machine last wrote it, not the moment its content was edited. Measured live before
 * this ran: all 106 notes reported the same "3d", making the Updated tab a stable but meaningless
 * ordering. Commit time is the editorial clock and is what a reader actually means by recent.
 *
 * One `git log` pass over the whole history, not one call per note. Newest commit first, so the
 * FIRST time a path appears is its newest — later occurrences are ignored. `core.quotePath=false`
 * matters: the default escapes non-ASCII bytes (`Ernährungsplan.md` comes back as
 * `"Ern\303\244hrungsplan.md"`), which would silently miss every umlaut note in this vault.
 *
 * `--relative` makes paths relative to `vaultDir` (git otherwise prints them from the repo root), so a
 * vault that is a subfolder of a repo — the sample vault — still matches its note paths.
 *
 * Not a concern of `basalt-ui-obsidian/core` — nothing there assumes a vault is a git repo, and this app's
 * one is. A non-repo (or no `git`) yields an empty map and every note keeps its filesystem mtime.
 */
async function gitEditTimes(vaultDir: string): Promise<ReadonlyMap<string, number>> {
  const times = new Map<string, number>()
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        '-C',
        vaultDir,
        '-c',
        'core.quotePath=false',
        'log',
        '--no-merges',
        '--relative',
        '--name-only',
        '--pretty=format:%ct',
      ],
      { maxBuffer: 128 * 1024 * 1024 },
    )
    let seconds = 0
    for (const line of stdout.split('\n')) {
      if (line === '') continue
      if (GIT_TIMESTAMP_LINE.test(line)) {
        seconds = Number(line)
        continue
      }
      if (!times.has(line)) times.set(line, seconds * 1000)
    }
  } catch {
    return new Map()
  }
  return times
}

/**
 * A note's `date` frontmatter as epoch ms at UTC midnight of that day, or `undefined` when it has none.
 * UTC, not local: a build on CI and a build on the mini must write the same `vault.json`.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
function frontmatterDate(frontmatter: Readonly<Record<string, unknown>>): number | undefined {
  const value = frontmatter['date']
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return undefined
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : undefined
}

/** `{ [path]: { id, at, subject, text }[] }`, newest first, for the notes with two or more revisions. */
async function historyJson(vaultDir: string, paths: readonly string[]): Promise<string> {
  const history = gitNoteHistory(vaultDir)

  async function revisionsOf(path: string) {
    const revisions = await history.list(path)
    if (revisions.length < 2) return undefined
    const kept = await Promise.all(
      revisions.slice(0, HISTORY_REVISIONS).map(async ({ id, at, subject }) => ({
        id,
        at,
        subject,
        text: await history.read(path, id),
      })),
    )
    return [path, kept] as const
  }

  const found = []
  for (let start = 0; start < paths.length; start += HISTORY_BATCH) {
    found.push(...(await Promise.all(paths.slice(start, start + HISTORY_BATCH).map(revisionsOf))))
  }
  return JSON.stringify(Object.fromEntries(found.filter((entry) => entry !== undefined)))
}

async function loadVaultData(vaultDir: string, withHistory: boolean): Promise<VaultData> {
  const index = await readVault(vaultDir)
  const editTimes = await gitEditTimes(vaultDir)

  // Patching the BUNDLE, not the index: `toVaultBundle` is where every note appears exactly once
  // (the tree ships paths and is relinked client-side — see that function's own doc), so this is
  // one pass over one array rather than a rewrite of four aliased views. Nothing else reads
  // `mtime`; the search index doesn't rank on it.
  //
  // The sample vault is the one vault whose notes carry their own calendar: its `date` frontmatter
  // is the editorial clock, and all 40 notes share one commit day, so git would order them alike.
  // Any other vault (a private one, or a copy of this one elsewhere) keeps the commit times.
  const isSample = resolve(vaultDir) === SAMPLE_VAULT_DIR
  const bundle = toVaultBundle(index)
  const notes = bundle.notes.map((note) => {
    const at =
      (isSample ? frontmatterDate(note.frontmatter) : undefined) ?? editTimes.get(note.path)
    return at === undefined ? note : { ...note, mtime: at }
  })

  const assets = new Map([
    [VAULT_ASSET_NAME, JSON.stringify({ ...bundle, notes })],
    [SEARCH_ASSET_NAME, serializeSearchIndex(buildSearchIndex(index))],
  ])
  if (withHistory) {
    const paths = index.notes.map((note) => note.path)
    assets.set(HISTORY_ASSET_NAME, await historyJson(vaultDir, paths))
  }
  return { assets }
}

export type VaultDataOptions = {
  /** Vault directory to read. Falls back to the `VAULT_DIR` env var, then to the repo's `sample-vault/`. */
  vaultDir?: string
}

function resolveSource(options: VaultDataOptions): { vaultDir: string; withHistory: boolean } {
  const configured = options.vaultDir ?? process.env['VAULT_DIR']
  return {
    vaultDir: configured === undefined || configured === '' ? SAMPLE_VAULT_DIR : configured,
    withHistory: process.env['VAULT_HISTORY'] === '1',
  }
}

/** The files a build emits from the vault, by name, read with the plugin's own configuration. */
export async function vaultAssets(
  options: VaultDataOptions = {},
): Promise<ReadonlyMap<string, string>> {
  const { vaultDir, withHistory } = resolveSource(options)
  return (await loadVaultData(vaultDir, withHistory)).assets
}

export function vaultData(options: VaultDataOptions = {}): Plugin {
  const { vaultDir, withHistory } = resolveSource(options)
  const served = new Set([
    VAULT_ASSET_NAME,
    SEARCH_ASSET_NAME,
    ...(withHistory ? [HISTORY_ASSET_NAME] : []),
  ])

  // Lazy + memoized per plugin instance — see the module doc's invalidation note.
  let dataPromise: Promise<VaultData> | undefined
  function getData(): Promise<VaultData> {
    dataPromise ??= loadVaultData(vaultDir, withHistory)
    return dataPromise
  }

  return {
    name: 'basalt-ui-obsidian-demo:vault-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.slice(1)
        if (name === undefined || !served.has(name)) {
          next()
          return
        }
        void getData().then(({ assets }) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(assets.get(name))
          return undefined
        }, next)
      })
    },
    async generateBundle() {
      const { assets } = await getData()
      for (const [fileName, source] of assets) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}
