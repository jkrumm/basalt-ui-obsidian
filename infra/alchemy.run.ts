// The public reader (vault.basalt-ui.com) on Cloudflare Workers: the built demo as static assets,
// no adapter, no SSR. Run from the repo root after `make build`:
// `bun run alchemy <deploy|plan|destroy> infra/alchemy.run.ts --stage <stage>`.
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import * as RemovalPolicy from 'alchemy/RemovalPolicy'
import * as Effect from 'effect/Effect'

const DOMAIN = 'vault.basalt-ui.com'

export default Alchemy.Stack(
  'basalt-ui-obsidian-demo',
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage
    // Only `prod` owns the domain. Every other stage is a preview on workers.dev.
    const prod = stage === 'prod'

    const reader = yield* Cloudflare.Worker('Reader', {
      name: prod ? 'basalt-ui-obsidian-demo' : `basalt-ui-obsidian-demo-${stage}`,
      assets: { directory: 'apps/demo/dist', notFoundHandling: 'single-page-application' },
      compatibility: { date: '2026-12-01' },
      domain: prod ? DOMAIN : undefined,
      workersDev: !prod,
    }).pipe(RemovalPolicy.retain(prod))

    return { url: reader.url }
  }),
)
