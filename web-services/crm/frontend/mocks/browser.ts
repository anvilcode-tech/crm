// MSW is the plug, not the backend: one handler hands every /api request to the Hono app.
// Nothing in src/ knows about it: switching to a real backend = not starting this worker.
import { http } from 'msw'
import { setupWorker } from 'msw/browser'
import { app } from '../server/app'

export const worker = setupWorker(http.all('*/api/*', ({ request }) => app.fetch(request)))
