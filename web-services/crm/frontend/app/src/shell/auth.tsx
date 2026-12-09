/** The sign-in and sign-up pages of the cabinet (/app/login, /app/register), in the look of the crm ones. */
import { api, Button, ErrorText, Field, Input, Link, setToken, tr, useNavigate, useQueryClient } from '@anvilcrm/web-sdk'
import { type FormEvent, type ReactNode, useState } from 'react'

import { BrandMark, LanguageSwitch, ThemeToggle } from './chrome.tsx'

export function AuthFrame({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="layout-auth">
      <div className="auth-card">
        <div className="auth-locale">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
        <Link to="/" className="auth-brandrow">
          <BrandMark />
          AnvilCRM
        </Link>
        <div>
          <h1 className="auth-title">{title}</h1>
          <p className="auth-sub">{sub}</p>
        </div>
        {children}
      </div>
    </main>
  )
}

function useSignIn(path: string) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (body: Record<string, string>) => {
    setBusy(true)
    setError(null)
    try {
      const { token } = await api<{ token: string }>(path, { body })
      setToken(token)
      qc.clear()
      await navigate({ to: '/app' })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return { error, busy, submit }
}

export function Login() {
  const { error, busy, submit } = useSignIn('/auth/login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit({ email, password })
  }
  return (
    <AuthFrame title={tr('Sign in')} sub={tr('Welcome back to your workspace.')}>
      <form onSubmit={onSubmit} className="auth-form" data-testid="login-form">
        <Field label={tr('Email')}>
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="login-email" />
        </Field>
        <Field label={tr('Password')}>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="login-password" />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy} data-testid="login-submit">
          {tr('Sign in')}
        </Button>
      </form>
      <div className="auth-links">
        <span className="ac-muted">{tr('No account yet?')}</span>
        <Link to="/app/register">{tr('Create one')}</Link>
      </div>
    </AuthFrame>
  )
}

export function Register() {
  const { error, busy, submit } = useSignIn('/auth/register')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit({ name, email, password })
  }
  return (
    <AuthFrame title={tr('Create an account')} sub={tr('Your workspace is ready in a minute.')}>
      <form onSubmit={onSubmit} className="auth-form" data-testid="register-form">
        <Field label={tr('Name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label={tr('Email')}>
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label={tr('Password')}>
          <Input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy}>
          {tr('Create account')}
        </Button>
      </form>
      <div className="auth-links">
        <span className="ac-muted">{tr('Have an account?')}</span>
        <Link to="/app/login">{tr('Sign in')}</Link>
      </div>
    </AuthFrame>
  )
}
