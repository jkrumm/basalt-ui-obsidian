// oxlint-disable import/no-default-export -- vite config requires a default export
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'
import { imageRuntimeCaching } from './vite-plugins/image-runtime-cache'
import { MAX_PRECACHE_BYTES, vaultData } from './vite-plugins/vault-data'

// The demo aliases the workspace package to its src/, one mapping resolving every subpath
// (e.g. basalt-ui-obsidian/core/search -> <src>/core/search).
const basaltObsidianSrc = fileURLToPath(
  new URL('../../packages/basalt-ui-obsidian/src', import.meta.url),
)

const ALLOWED_HOSTS = ['brain.test', 'brain.mini.jkrumm.com']

/**
 * Visit counting for the public demo only: a build carries the tracker when
 * `VAULT_UMAMI_WEBSITE_ID` is set, which only `.github/workflows/deploy.yml` does. A private
 * vault's build must never send its note paths or titles anywhere.
 */
function umami(): Plugin {
  const websiteId = process.env['VAULT_UMAMI_WEBSITE_ID']
  return {
    name: 'umami',
    transformIndexHtml: () =>
      websiteId
        ? [
            {
              tag: 'script',
              attrs: {
                defer: true,
                src: 'https://umami.jkrumm.com/p.js',
                'data-website-id': websiteId,
                'data-domains': 'vault.basalt-ui.com',
              },
              injectTo: 'head',
            },
          ]
        : [],
  }
}

export default defineConfig({
  server: { port: 7733, allowedHosts: ALLOWED_HOSTS },
  preview: { port: 7733, allowedHosts: ALLOWED_HOSTS },
  resolve: {
    alias: {
      'basalt-ui-obsidian': basaltObsidianSrc,
    },
  },
  plugins: [
    vaultData(),
    umami(),
    // tanstackRouter must precede the React plugin — it generates `src/routeTree.gen.ts` from the
    // `src/routes/` tree and rewrites route files for code-splitting before React's transform runs.
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    ...basalt({
      themeColor: 'auto',
      app: {
        name: 'Vault Reader',
        shortName: 'Vault',
        description:
          'A demo of basalt-ui-obsidian: read, search and follow the links of an Obsidian vault in the browser, also offline.',
        // One canonical for every path: the demo is one page to a search engine.
        seo: { url: 'https://vault.basalt-ui.com/' },
        // The bar follows the page's scheme, drawn under the iOS status bar (basalt-ui >= 3.27.0).
        statusBarStyle: 'default',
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
          // an already-open tab. `src/lib/sw-update.ts` registers through the bare
          // `navigator.serviceWorker` API instead and owns both halves; see its module doc.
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
            maximumFileSizeToCacheInBytes: MAX_PRECACHE_BYTES,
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
  ],
})
