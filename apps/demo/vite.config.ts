// oxlint-disable import/no-default-export -- vite config requires a default export
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { imageRuntimeCaching } from './vite-plugins/image-runtime-cache'
import { iosStatusBarFix } from './vite-plugins/ios-status-bar'
import { vaultData } from './vite-plugins/vault-data'

// Alias the two workspace packages to their `src/`, same mechanism as the basalt-ui playground's
// `basaltSrc` (a single bare-specifier -> directory mapping resolves every subpath import too,
// e.g. `obsidian-vault-core/search` -> `<src>/search`) — the demo exercises real source with HMR
// instead of a `dist/` that doesn't exist yet, since both packages are being written alongside it.
const obsidianCoreSrc = fileURLToPath(
  new URL('../../packages/obsidian-vault-core/src', import.meta.url),
)
const basaltObsidianSrc = fileURLToPath(
  new URL('../../packages/basalt-ui-obsidian/src', import.meta.url),
)

const ALLOWED_HOSTS = ['brain.test', 'brain.mini.jkrumm.com']

export default defineConfig({
  server: { port: 7733, allowedHosts: ALLOWED_HOSTS },
  preview: { port: 7733, allowedHosts: ALLOWED_HOSTS },
  resolve: {
    alias: {
      'basalt-ui-obsidian': basaltObsidianSrc,
      'obsidian-vault-core': obsidianCoreSrc,
    },
  },
  plugins: [
    vaultData(),
    // tanstackRouter must precede the React plugin — it generates `src/routeTree.gen.ts` from the
    // `src/routes/` tree and rewrites route files for code-splitting before React's transform runs.
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    ...basalt({
      themeColor: 'auto',
      app: {
        name: 'Brain — Vault Reader',
        shortName: 'Brain',
        description: 'A read-only, offline-capable reader for an Obsidian vault.',
        display: 'standalone',
        icons: [
          { src: '/favicon.svg', type: 'image/svg+xml', rel: 'icon' },
          { src: '/favicon.ico', rel: 'shortcut icon' },
          { src: '/favicon-96x96.png', sizes: '96x96', type: 'image/png', rel: 'icon' },
          { src: '/apple-touch-icon.png', sizes: '180x180', rel: 'apple-touch-icon' },
          {
            src: '/web-app-manifest-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/web-app-manifest-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        serviceWorker: {
          // Overrides `basalt()`'s default `injectRegister: 'auto'`. That default emits a
          // `registerSW.js` that only calls `navigator.serviceWorker.register` — no update polling
          // and no reaction when a new worker claims the page, which is why a deploy did not reach
          // an already-open tab. `src/lib/sw-update.ts` registers through `virtual:pwa-register`
          // instead and owns both halves; see its module doc.
          injectRegister: null,
          workbox: {
            // The whole corpus (app shell + vault content) is ~750 KB across ~110 notes — smaller
            // than a typical app-shell bundle on its own, so precache everything (json included, for
            // vault.json/search-index.json) and serve cache-first. No incremental sync, no ETag
            // revalidation, no IndexedDB — not worth building for a corpus this size.
            globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,json,webmanifest}'],
            // `VaultBundle` (vault.json) carries every note three times over (once in `notes[]`,
            // once each in the `byPath`/`bySlug` record views over the same objects), so the JSON is
            // several times the size of the source markdown — vault.json is ~8.3 MiB today and grows
            // with the vault. Workbox's 2 MiB default rejects that file from the precache outright,
            // and an over-ceiling file fails the build (vite-plugin-pwa throws in closeBundle), so
            // keep the ceiling far past the vault's current size.
            maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
            // One runtime-caching rule, scoped narrowly to the image CDN — see
            // `vite-plugins/image-runtime-cache.ts` for why precache alone (globPatterns above)
            // can't reach these (they're runtime <img> fetches against a separate origin, not build
            // output) and why CacheFirst is safe for them (content-addressed transform URLs). There
            // is no auth today (this deploys tailnet-only), but the rule stays deliberately narrow:
            // a cached login redirect or a cached 5xx is the classic way a PWA shell bricks itself,
            // and `cacheableResponse: { statuses: [0, 200] }` inside `imageRuntimeCaching` is what
            // keeps a non-200 (opaque failures aside, which report as 0 either way) from ever
            // entering this cache. `/api` and `/auth` stay denylisted from the navigation fallback
            // below regardless — this rule's `urlPattern` can't match either path, since it only
            // matches the CDN origin.
            runtimeCaching: [imageRuntimeCaching()],
            navigateFallbackDenylist: [/^\/api/, /^\/auth/],
          },
        },
      },
    }),
    // Runs after `basalt()` regardless of array position (order: 'post') — see
    // vite-plugins/ios-status-bar.ts for why this can't instead be an `app` option.
    iosStatusBarFix(),
  ],
})
