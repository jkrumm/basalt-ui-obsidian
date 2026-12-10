/**
 * `vaultData` — reads an Obsidian vault directory at build/dev time and serves it to the browser
 * as two fetchable static JSON assets: the `VaultBundle` (`vault.json`) and a serialized MiniSearch
 * index (`search-index.json`). The browser has no filesystem, so this is the only place `readVault`
 * ever runs.
 *
 * Fetchable static JSON (not a virtual module) on purpose: the service worker can precache it
 * alongside the app shell, and refreshing vault content after a re-crawl only needs these two files
 * rewritten — not a rebuild of the JS bundle the way a virtual-module import would.
 *
 * Dev: served from an in-memory middleware. Build: emitted via `generateBundle`.
 *
 * Invalidation: the vault is read once per plugin instance and cached for its lifetime. Vite
 * creates a fresh plugin instance every time the dev server (re)starts, so a restart re-reads the
 * vault from disk — that is the "invalidate on restart" story. There is no file watcher: watching
 * ~110 markdown files for a personal vault that changes a few times a day isn't worth the
 * complexity here, and a `readVault` pass is cheap enough (~750 KB of markdown) that "restart to
 * refresh" is the right tradeoff for a demo app.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readVault } from 'basalt-ui-obsidian/core'
import {
  buildSearchIndex,
  serializeSearchIndex,
  toVaultBundle,
} from 'basalt-ui-obsidian/core/search'
import type { Plugin } from 'vite'

const execFileAsync = promisify(execFile)

// Deliberately no default. A hardcoded absolute path leaks a username and directory layout into
// git (see rules/security.md), and on a fresh clone it would silently read whatever happens to sit
// at that path instead of failing. Point `VAULT_DIR` at your own vault.
const VAULT_DIR_HELP =
  'No vault directory configured. Set VAULT_DIR (e.g. `VAULT_DIR=~/MyVault bun run dev`) or pass ' +
  '`vaultDir` to the vaultData() plugin.'

const VAULT_ASSET_NAME = 'vault.json'
const SEARCH_ASSET_NAME = 'search-index.json'

type VaultData = {
  readonly vaultJson: string
  readonly searchJson: string
  readonly noteCount: number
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

async function loadVaultData(vaultDir: string): Promise<VaultData> {
  const index = await readVault(vaultDir)
  const editTimes = await gitEditTimes(vaultDir)

  // Patching the BUNDLE, not the index: `toVaultBundle` is where every note appears exactly once
  // (the tree ships paths and is relinked client-side — see that function's own doc), so this is
  // one pass over one array rather than a rewrite of four aliased views. Nothing else reads
  // `mtime`; the search index doesn't rank on it.
  const bundle = toVaultBundle(index)
  const notes = bundle.notes.map((note) => {
    const edited = editTimes.get(note.path)
    return edited === undefined ? note : { ...note, mtime: edited }
  })

  return {
    vaultJson: JSON.stringify({ ...bundle, notes }),
    searchJson: serializeSearchIndex(buildSearchIndex(index)),
    noteCount: index.notes.length,
  }
}

export type VaultDataOptions = {
  /** Vault directory to read. Falls back to the `VAULT_DIR` env var; one of the two is required. */
  vaultDir?: string
}

export function vaultData(options: VaultDataOptions = {}): Plugin {
  const configured = options.vaultDir ?? process.env['VAULT_DIR']
  if (configured === undefined || configured === '') throw new Error(VAULT_DIR_HELP)
  // Re-declared with an explicit type rather than relying on the narrowing above: `getData` below
  // is a hoisted function declaration, and TS will not carry a narrowing into one.
  const vaultDir: string = configured

  // Lazy + memoized per plugin instance — see the module doc's invalidation note.
  let dataPromise: Promise<VaultData> | undefined
  function getData(): Promise<VaultData> {
    dataPromise ??= loadVaultData(vaultDir)
    return dataPromise
  }

  return {
    name: 'basalt-ui-obsidian-demo:vault-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === `/${VAULT_ASSET_NAME}`) {
          void getData().then(({ vaultJson }) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(vaultJson)
            return undefined
          }, next)
          return
        }
        if (req.url === `/${SEARCH_ASSET_NAME}`) {
          void getData().then(({ searchJson }) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(searchJson)
            return undefined
          }, next)
          return
        }
        next()
      })
    },
    async generateBundle() {
      const { vaultJson, searchJson } = await getData()
      this.emitFile({ type: 'asset', fileName: VAULT_ASSET_NAME, source: vaultJson })
      this.emitFile({ type: 'asset', fileName: SEARCH_ASSET_NAME, source: searchJson })
    },
  }
}
