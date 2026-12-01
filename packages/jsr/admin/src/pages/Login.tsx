// /app/admin/login: "Admin sign in" (packages/admin_ui/src/pages/login.rs). POST /api/admin/login answers the token and the identity; the token is the one of the cabinet.
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { setToken, tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, humanError, useAdminMe, useToken, type Me } from '../api.ts'
import { Field, Form, Input } from '../ui/forms.tsx'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/primitives.tsx'
import { AdminRoot } from '../ui/shell.tsx'
import { ErrorBanner } from './shared.tsx'

function AdminLoginCore() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const token = useToken()
  const me = useAdminMe()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // already signed in (the cabinet shares the token): straight to the admin
  useEffect(() => {
    if (token && me.data) void navigate({ to: '/app/admin', replace: true })
  }, [token, me.data, navigate])

  const submit = async () => {
    if (!email.trim() || !password) return setError(tr('Enter your email and password.'))
    setBusy(true)
    try {
      const r = await adminApi<Me & { token: string }>('POST', '/login', 'screen.adminLogin', { email: email.trim(), password })
      qc.clear()
      setToken(r.token)
      setPassword('')
      setError('')
      void navigate({ to: '/app/admin' })
    } catch (e) {
      setError(humanError(e, false))
    }
    setBusy(false)
  }

  return (
    <AdminRoot>
      <div className="adm-center" data-spec="screen.adminLogin" data-testid="adm-login">
        <Card className="adm-login">
          <CardHeader>
            <CardTitle>{tr('Admin sign in')}</CardTitle>
            <CardDescription>{tr('Use an account with admin permissions.')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Form className="adm-form" onSubmit={() => void submit()}>
              <ErrorBanner error={error} />
              <Field label={tr('Email')}>
                <Input type="email" autoComplete="username" data-testid="adm-login-email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label={tr('Password')}>
                <Input type="password" autoComplete="current-password" data-testid="adm-login-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" loading={busy} data-testid="adm-login-submit">{tr('Sign in')}</Button>
            </Form>
            <p className="adm-login-site"><a href="/" data-testid="adm-login-site">{tr('Back to the main site')}</a></p>
          </CardContent>
        </Card>
      </div>
    </AdminRoot>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { login } })`). */
export const AdminLogin = overridable('login', AdminLoginCore)
