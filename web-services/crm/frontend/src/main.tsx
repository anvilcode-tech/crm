import './modules/admin/setup' // connects the shared admin (../../packages/jsr/admin) to this app, before anything of it renders
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { configureUi } from '@lab/ui'
import { getLang, onLangChanged, setLang, tr, useLang } from './core/i18n'
import { clearToasts } from './components/ui/toast'
import { setTheme } from './core/auth/me'
import { createRoot } from 'react-dom/client'
import { apiMode } from './core/mode'
import { router } from './router'
// the look of the lab's ui-kit (the shadcn new-york theme), then the cabinet's own rules, then the dev tools and the admin (scoped under .adm)
import './styles/fonts.css'
import './styles/ui-kit.css'
import './styles/crm.css'
import './styles/brand.css'
import '@lab/ui/date-picker.css' // the Date field and the Calendar of the shared UI (../ui)
import './core/dev/dev.css'
import '@lab/admin/admin.css'

configureUi({ tr, locale: () => (getLang() === 'ru' ? 'ru-RU' : 'en-US') }) // the shared UI (../ui) takes the texts and the locale from this app
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
// dev only: the in-page tests reset the app without reloading the page: they clear the cache of answers and the toasts, and put the language back, through these
if (import.meta.env.DEV) {
  const w = window as unknown as { __labQueryClient?: QueryClient; __labClearToasts?: () => void; __labSetLang?: typeof setLang; __labResetTheme?: () => void }
  w.__labQueryClient = queryClient
  w.__labClearToasts = clearToasts
  w.__labSetLang = setLang
  w.__labResetTheme = () => setTheme('system')
}
setTheme(localStorage.getItem('crm-theme') === 'dark' ? 'dark' : localStorage.getItem('crm-theme') === 'light' ? 'light' : 'system')

async function start() {
  // proto mode: the fake backend (the store, the worker and the panel host) answers /api in the page. Stage and production: the real loco backend, nothing is started.
  // spelled out here: the bundler then drops the dynamic imports below from a production build
  if ((import.meta.env.DEV || import.meta.env.VITE_PROTO_BUILD === '1') && apiMode() === 'proto') {
    const { loadOrSeed } = await import('../server/persist')
    const { worker } = await import('../mocks/browser')
    const { installDebugHost } = await import('../mocks/host')
    loadOrSeed()
    installDebugHost()
    try {
      await worker.start({ onUnhandledFrame: 'bypass', quiet: true, serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` } }) // /demo/mockServiceWorker.js in the demo build
    } catch {
      const { installFetchFallback } = await import('../mocks/fallback')
      installFetchFallback()
    }
  }
  // /api is answered from here on: the e2e wait for this
  ;(window as unknown as { __labApiReady?: boolean }).__labApiReady = true
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
}
/** A new language renders every screen again (the router is keyed by it) and asks the data again. */
function App() {
  const lang = useLang()
  return <RouterProvider key={lang} router={router} />
}
onLangChanged(() => queryClient.invalidateQueries())

void start()
