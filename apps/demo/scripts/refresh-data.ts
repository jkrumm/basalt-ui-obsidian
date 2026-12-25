/**
 * Stage a copy of a built site with only the vault's files renewed: `vault.json`,
 * `search-index.json`, `history.json` and their revisions in `sw.js`. The result equals a full
 * build of the same app over the same vault. On any doubt it exits non-zero with the reason, and
 * `make refresh` runs the full build.
 *
 * Runs under Node, as Vite does: the note order comes from `localeCompare`, whose collation is the
 * runtime's own. Whether the app itself changed is the Makefile's question, not this script's.
 *
 * Usage: node refresh-data.ts <dist-dir> <staging-dir>
 */
import { createHash } from 'node:crypto'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_PRECACHE_BYTES, VAULT_ASSET_NAMES, vaultAssets } from '../vite-plugins/vault-data.ts'

const PRECACHE_ENTRY = /\{url:"([^"]+)",revision:(?:null|"([0-9a-f]{32})")\}/g

const md5 = (content: string | Uint8Array) => createHash('md5').update(content).digest('hex')

/** url -> revision (undefined for a hashed asset); throws when the list does not describe `dist`. */
function readPrecache(dist: string, worker: string): ReadonlyMap<string, string | undefined> {
  const entries = [...worker.matchAll(PRECACHE_ENTRY)]
  const precache = new Map(entries.map(([, url = '', revision]) => [url, revision]))
  const revisions = worker.split('revision:').length - 1
  if (entries.length === 0 || entries.length !== revisions || precache.size !== revisions) {
    throw new Error(`sw.js: read ${precache.size} of ${revisions} precache entries`)
  }
  for (const [url, revision] of precache) {
    const content = readFileSync(join(dist, url))
    if (revision !== undefined && revision !== md5(content)) {
      throw new Error(`sw.js: the revision of ${url} is not that of the built file`)
    }
  }
  return precache
}

async function refreshData(dist: string, stage: string): Promise<void> {
  let worker = readFileSync(join(dist, 'sw.js'), 'utf8')
  const precache = readPrecache(dist, worker)
  const assets = await vaultAssets()

  for (const name of VAULT_ASSET_NAMES) {
    const source = assets.get(name)
    const revision = precache.get(name)
    if (source === undefined && !precache.has(name)) continue
    if (source === undefined || revision === undefined) {
      throw new Error(`sw.js: ${name} is in only one of the precache list and the vault's files`)
    }
    if (Buffer.byteLength(source) > MAX_PRECACHE_BYTES) {
      throw new Error(`${name} is over the precache size limit`)
    }
    worker = worker.replace(
      `{url:"${name}",revision:"${revision}"}`,
      `{url:"${name}",revision:"${md5(source)}"}`,
    )
  }

  cpSync(dist, stage, { recursive: true })
  for (const [name, source] of assets) writeFileSync(join(stage, name), source)
  writeFileSync(join(stage, 'sw.js'), worker)
}

const [dist, stage] = process.argv.slice(2)
if (dist === undefined || stage === undefined) {
  throw new Error('usage: node refresh-data.ts <dist-dir> <staging-dir>')
}
try {
  await refreshData(dist, stage)
} catch (error) {
  process.stderr.write(`  ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
