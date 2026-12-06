import './index.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import { createQueryClient } from 'basalt-ui/data'
import { BasaltProvider, routerDefaults } from 'basalt-ui/router'
import type { ReactNode } from 'react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RoutePending } from './components/route-pending'
import { registerServiceWorker } from './lib/sw-update'
import { routeTree } from './routeTree.gen'

// The error and not-found screens compose `basalt-ui/page` (about 80 kB gzip), so each is its own
// chunk, fetched at start: a loader that fails offline still has its screen.
const RouteError = lazyRouteComponent(() => import('./components/route-error'), 'RouteError')
const RouteMissing = lazyRouteComponent(() => import('./components/route-missing'), 'RouteMissing')
void RouteError.preload?.()
void RouteMissing.preload?.()

const queryClient = createQueryClient()
const defaults = routerDefaults()

const router = createRouter({
  routeTree,
  context: { queryClient },
  ...defaults.options,
  Wrap: ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  ),
  defaultPendingComponent: RoutePending,
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: RouteMissing,
})
defaults.bind(router)

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Before render, not after: `registerSW({ immediate: true })` should be in flight while React
// mounts, so a tab opened moments after a deploy picks the new worker up on this load rather than
// the next one.
registerServiceWorker()

const root = document.getElementById('root')
if (!root) throw new Error('root element not found')

createRoot(root).render(
  <StrictMode>
    <BasaltProvider link={defaults.link} scheme="dark">
      <RouterProvider router={router} />
    </BasaltProvider>
  </StrictMode>,
)
