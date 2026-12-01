// When the service worker cannot be registered (a private window, an embedded browser) the same Hono app
// still answers: /api calls are routed to it directly. The debug agent keeps recording them, because the
// hook sits below its fetch wrapper.
import { app } from '../server/app'

declare global {
  interface Window {
    __labFetchHook?: typeof fetch
    __labAgent?: { origFetch: typeof fetch }
  }
}

export function installFetchFallback(): void {
  const orig = window.__labAgent?.origFetch ?? window.fetch.bind(window)
  const handler = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init)
    return new URL(req.url, location.href).pathname.startsWith('/api') ? Promise.resolve(app.fetch(req)) : orig(input, init)
  }
  if (window.__labAgent) window.__labFetchHook = handler as typeof fetch
  else window.fetch = handler as typeof fetch
  console.info('[crm] service worker unavailable: /api is served by the in-page fallback')
}
