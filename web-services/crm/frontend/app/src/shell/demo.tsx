/**
 * The demo: `/app/demo` ("Try the demo" of the landing) asks the server for a workspace of the visitor's own (`POST /api/demo`: a throwaway account with the
 * sample data of every module, deleted after a day) and opens the cabinet in it, without a sign-up. A person who is signed in is asked first, because the
 * demo replaces their session. `DemoBanner` is the strip on top of every page of a demo account.
 */
import { api, ApiError, Button, ErrorText, getToken, Link, setToken, setWorkspaceId, tr, useNavigate, useQuery, useQueryClient } from '@anvilcrm/web-sdk'
import { useCallback, useEffect, useRef, useState } from 'react'

import { AuthFrame } from './auth.tsx'

export function Demo() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const signedIn = !!getToken()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ user: { name: string }; demo?: boolean }>('/me'), enabled: signedIn, retry: false })
  const realUser = signedIn && me.isSuccess && !me.data.demo

  const start = useCallback(async () => {
    setError(null)
    try {
      if (getToken()) await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
      const { token } = await api<{ token: string }>('/demo', { method: 'POST' })
      setToken(token)
      setWorkspaceId(null)
      qc.clear()
      await navigate({ to: '/app', replace: true })
    } catch (e) {
      setError(e)
    }
  }, [navigate, qc])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    if (signedIn && me.isPending) return
    if (signedIn && me.isSuccess && me.data.demo) {
      started.current = true
      void navigate({ to: '/app', replace: true }) // already in a demo: back to it
      return
    }
    if (realUser) return // asked below
    started.current = true
    void start()
  }, [signedIn, me.isPending, me.isSuccess, me.data, realUser, navigate, start])

  if (realUser) {
    return (
      <AuthFrame title={tr('Open the demo?')} sub={tr('You are signed in as {name}. The demo signs you out and opens a workspace with sample data.', { name: me.data.user.name })}>
        <div className="ac-demo-choice">
          <Button onClick={() => void start()} data-testid="demo-confirm">
            {tr('Open the demo')}
          </Button>
          <Link to="/app" className="ui-button ui-button-outline ui-button-md" data-testid="demo-cancel">
            {tr('Back to my workspace')}
          </Link>
        </div>
        <ErrorText error={error} />
      </AuthFrame>
    )
  }
  const off = error instanceof ApiError && error.status === 404
  return (
    <AuthFrame title={tr('The demo')} sub={off ? tr('The demo is off on this installation.') : error ? tr('The demo could not start.') : tr('Opening the demo…')}>
      {error !== null && !off && <ErrorText error={error} />}
      {error !== null && (
        <Link to="/" className="ui-button ui-button-outline ui-button-md">
          {tr('Back to the home page')}
        </Link>
      )}
    </AuthFrame>
  )
}

/** The strip on top of every page of a demo account: what it is and the ways on. */
export function DemoBanner() {
  const qc = useQueryClient()
  const signUp = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    setToken(null)
    qc.clear()
    location.assign('/app/register')
  }
  return (
    <div className="ac-demo-banner" role="note" data-testid="demo-banner">
      <span>{tr('This is a demo workspace of your own: change anything, it is deleted after a day.')}</span>
      <span className="ac-demo-banner-links">
        <Link to="/docs/custom" className="ui-button ui-button-outline ui-button-sm" data-testid="demo-docs">
          {tr('Build a package')}
        </Link>
        <button type="button" className="ui-button ui-button-default ui-button-sm" onClick={() => void signUp()} data-testid="demo-signup">
          {tr('Sign up')}
        </button>
      </span>
    </div>
  )
}
