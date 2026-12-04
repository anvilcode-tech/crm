// /app/demo: the entry of the public demo (crm.anvilcode.ru/demo). The cabinet runs on the in-page backend (the Hono app of server/ behind the MSW service worker, with the demo
// data of the prototype) and the visitor is signed in as the demo user at once: no sign-in page. Outside the demo (the real app) it sends the visitor to the demo build.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { api, getToken, setToken } from '../../core/api'
import { getLang, tr } from '../../core/i18n'
import { isDemo, leaveDemo, PROTO_AVAILABLE } from '../../core/mode'

/** The demo user of the demo's data (server/db/people.ts `theDemo`); not imported, so the real /app bundle carries no seed. */
const DEMO = { email: 'user@mail.com', password: 'pass' }

/** The public address of the source code (CRM-1), shown on the banner of the demo. */
export const REPO_URL = 'https://github.com/anvilcode-tech/crm'
/** The page of the service that sells this CRM, on the domain of the language (anvilcode.ru Russian, anvilcode.tech English). */
export const orderUrl = () => (getLang() === 'ru' ? 'https://anvilcode.ru/crm' : 'https://anvilcode.tech/crm')

export function Demo() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    // the real app has no in-page backend: the demo is its own build at /demo
    if (!PROTO_AVAILABLE) return void location.replace('/demo/app/demo')
    // a development tab that is not in the demo yet: the in-page backend starts with the page, so load it again as the demo
    if (!isDemo()) {
      const url = new URL(location.href)
      url.searchParams.set('demo', '1')
      return void location.replace(url.toString())
    }
    if (getToken()) return void navigate({ to: '/app', replace: true })
    api<{ token: string }>('POST', '/auth/login', { from: 'screen.demo', body: DEMO })
      .then((r) => {
        setToken(r.token)
        void navigate({ to: '/app', replace: true })
      })
      .catch((e) => setError(String(e)))
  }, [navigate])
  return (
    <div className="layout-auth" data-spec="screen.demo" data-testid="demo-start">
      <div className="auth-card">
        <p className="auth-sub">{error ? tr('The demo could not start: {error}', { error }) : tr('Opening the demo…')}</p>
      </div>
    </div>
  )
}

/** The strip on top of every page of the demo: what it is, the source code and where to order one. */
export function DemoBanner() {
  if (!isDemo()) return null
  return (
    <div className="crm-demo" role="note" data-testid="demo-banner">
      <span>{tr('This is the demo: everything runs in your browser and the changes stay only here.')}</span>
      <span className="crm-demo-links">
        {REPO_URL && <a className="ui-button ui-button-outline ui-button-sm" href={REPO_URL} target="_blank" rel="noopener" data-testid="demo-source">{tr('Source code')}</a>}
        <a className="ui-button ui-button-default ui-button-sm" href={orderUrl()} onClick={() => leaveDemo()} data-testid="demo-order">{tr('Order a CRM like this')}</a>
      </span>
    </div>
  )
}
