import { createRouter } from '@tanstack/react-router'
import { tr } from './core/i18n'
import { routeTree } from './routeTree.gen' // generated from src/routes by the TanStack router plugin (vite.config.ts)

// an address under /app that is no page: the text of the real app (`Page not found`), the same for every language through tr()
const NotFound = () => <p className="app-status" data-testid="not-found">{tr('Page not found')}</p>

export const router = createRouter({ routeTree, defaultNotFoundComponent: NotFound, basepath: import.meta.env.BASE_URL === '/demo/' ? '/demo' : '/' }) // the demo build lives under /demo (its addresses are /demo/app/...)

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
