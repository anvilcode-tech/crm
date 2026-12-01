// The auth pages at the addresses of the other services: /app/login, /app/signup, /app/forgot, /app/reset?token=, /app/verify?token=, and the account page.
// The shapes are loco's: a refused sign in or token is a 401 (`where` says which), an unconfirmed address a 403 `not_confirmed`, a rate limit a 429.
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, type ReactNode } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { Forgot as ForgotSchema, Login as LoginSchema, MIN_PASSWORD, Register as RegisterSchema, Reset as ResetSchema } from '../../../shared/schemas'
import { tr } from '../../core/i18n'
import { api, ApiError, setToken } from '../../core/api'
import { LanguageSwitch, ThemeToggle, useMe } from '../../core/auth/me'
import { Button, Card, CardContent, DetailList, Loading, PageHeader } from '../../components/ui/kit'

function serverText(e: unknown, where?: 'login' | 'token'): string {
  if (!(e instanceof ApiError)) return tr('Cannot reach the server: {error}', { error: String(e) })
  const m = e.body.error
  if (e.status === 401 && where === 'login') return tr('Wrong email or password.')
  if (e.status === 401 && where === 'token') return tr('The link is invalid or has expired. Request a new one.')
  if (e.status === 429) return tr('Too many attempts. Try again in a few minutes.')
  if (e.status === 403 && m === 'not_confirmed') return tr('Confirm your email first: open the link from the letter we sent.')
  if (e.status < 500 && m && m !== 'unauthorized') return tr(m, { min: MIN_PASSWORD, what: tr('Name') })
  return tr('Server error ({status}). Please try again later.', { status: e.status })
}
const fieldText = (msg: string | undefined, what: string) => (msg ? tr(msg, { what: tr(what), min: MIN_PASSWORD }) : '')

function AuthCard({ title, subtitle, spec, children }: { title: string; subtitle?: string; spec: string; children: ReactNode }) {
  return (
    <div className="layout-auth" data-spec={spec}>
      <div className="auth-card">
        <div className="auth-locale">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
        <a href="/" className="ui-brand" data-testid="auth-logo"><span className="ui-brand-mark" aria-hidden="true">A</span>AnvilCode CRM</a>
        <div>
          <h1 className="auth-title" data-testid="auth-title">{title}</h1>
          {subtitle && <p className="auth-sub">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  )
}

function AuthField({ label, type = 'text', autoComplete, testid, hint, error, reg }: { label: string; type?: string; autoComplete?: string; testid: string; hint?: string; error?: string; reg: UseFormRegisterReturn }) {
  return (
    <div className="ui-field" data-invalid={!!error || undefined}>
      <label className="ui-label" htmlFor={testid}>{label}</label>
      <input id={testid} data-testid={testid} className="ui-input" type={type} autoComplete={autoComplete} aria-invalid={!!error} {...reg} />
      {(error || hint) && <span className={error ? 'ui-field-error' : 'ui-field-description'} data-testid={`${testid}-hint`}>{error || hint}</span>}
    </div>
  )
}

const Messages = ({ error, notice }: { error?: string; notice?: string }) => (
  <>
    {error && <p className="auth-error" role="alert" data-testid="auth-error">{error}</p>}
    {notice && <p className="auth-notice" role="status" data-testid="auth-notice">{notice}</p>}
  </>
)

export function Login() {
  const navigate = useNavigate()
  const left = useSearch({ from: '/app/login' })
  const qc = useQueryClient()
  const form = useForm<LoginSchema>({ resolver: zodResolver(LoginSchema), reValidateMode: 'onSubmit', defaultValues: { email: '', password: '' } })
  const e = form.formState.errors
  const login = useMutation({
    mutationFn: (body: LoginSchema) => api<{ token: string }>('POST', '/auth/login', { from: 'form.login', body }),
    onSuccess: (r) => {
      setToken(r.token)
      qc.clear()
      void navigate({ to: '/app' })
    },
  })
  return (
    <AuthCard spec="screen.login" title={tr('Sign in')} subtitle={tr('Sign in to your account')}>
      <form className="auth-form" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
        <AuthField testid="login-email" label={tr('Email')} type="email" autoComplete="username" error={fieldText(e.email?.message, 'Email')} reg={form.register('email', { onChange: () => form.clearErrors('email') })} />
        <AuthField testid="login-password" label={tr('Password')} type="password" autoComplete="current-password" error={fieldText(e.password?.message, 'Password')} reg={form.register('password', { onChange: () => form.clearErrors('password') })} />
        <Messages error={login.isError ? serverText(login.error, 'login') : undefined} notice={left.deleted ? tr('Your account has been deleted.') : left.changed ? tr('Your password has been changed. Sign in with the new one.') : undefined} />
        <Button type="submit" data-testid="login-submit" loading={login.isPending}>{login.isPending ? tr('Signing in…') : tr('Sign in')}</Button>
      </form>
      <div className="auth-links">
        <Link to="/app/forgot" data-testid="link-forgot">{tr('Forgot password?')}</Link>
        <Link to="/app/signup" data-testid="link-signup">{tr('Sign up')}</Link>
      </div>
    </AuthCard>
  )
}

export function Signup() {
  const form = useForm<RegisterSchema>({ resolver: zodResolver(RegisterSchema), reValidateMode: 'onSubmit', defaultValues: { name: '', email: '', password: '', passwordConfirm: '' } })
  const e = form.formState.errors
  // loco answers {} whatever the address: an email that is taken looks like a new one, nobody learns who is registered
  const signup = useMutation({ mutationFn: ({ name, email, password }: RegisterSchema) => api('POST', '/auth/register', { from: 'form.signup', body: { name, email, password } }) })
  const resend = useMutation({ mutationFn: (email: string) => api('POST', '/auth/resend-verification-mail', { from: 'form.signup', body: { email } }) })
  if (signup.isSuccess) {
    const email = form.getValues('email')
    return (
      <AuthCard spec="screen.signup" title={tr('Sign up')}>
        <p className="auth-notice" role="status" data-testid="signup-done" data-email={email}>{tr('We sent an email to {email}. Follow the link in it to confirm your address.', { email })}</p>
        {resend.isError && <p className="auth-error" role="alert">{serverText(resend.error)}</p>}
        <Button variant="outline" data-testid="signup-resend" loading={resend.isPending} onClick={() => resend.mutate(email)}>{tr('Send again')}</Button>
        <Link className="ui-button ui-button-default ui-button-md" to="/app/login" data-testid="link-login">{tr('Go to sign in')}</Link>
      </AuthCard>
    )
  }
  return (
    <AuthCard spec="screen.signup" title={tr('Sign up')} subtitle={tr('Create an account — a confirmation link will be sent to your email')}>
      <form className="auth-form" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
        <AuthField testid="signup-name" label={tr('Name')} autoComplete="name" error={fieldText(e.name?.message, 'Name')} reg={form.register('name', { onChange: () => form.clearErrors('name') })} />
        <AuthField testid="signup-email" label={tr('Email')} type="email" autoComplete="username" error={fieldText(e.email?.message, 'Email')} reg={form.register('email', { onChange: () => form.clearErrors('email') })} />
        <AuthField testid="signup-password" label={tr('Password')} type="password" autoComplete="new-password" hint={tr('At least 8 characters')} error={fieldText(e.password?.message, 'Password')} reg={form.register('password', { onChange: () => form.clearErrors('password') })} />
        <AuthField testid="signup-password2" label={tr('Repeat password')} type="password" autoComplete="new-password" error={fieldText(e.passwordConfirm?.message, 'Repeat password')} reg={form.register('passwordConfirm', { onChange: () => form.clearErrors('passwordConfirm') })} />
        <Messages error={signup.isError ? serverText(signup.error) : undefined} />
        <Button type="submit" data-testid="signup-submit" loading={signup.isPending}>{signup.isPending ? tr('Creating…') : tr('Sign up')}</Button>
      </form>
      <div className="auth-links"><Link to="/app/login" data-testid="link-login">{tr('Already have an account? Sign in')}</Link></div>
    </AuthCard>
  )
}

export function Forgot() {
  const form = useForm<ForgotSchema>({ resolver: zodResolver(ForgotSchema), reValidateMode: 'onSubmit', defaultValues: { email: '' } })
  const forgot = useMutation({ mutationFn: (body: ForgotSchema) => api('POST', '/auth/forgot', { from: 'form.forgot', body }) })
  return (
    <AuthCard spec="screen.forgot" title={tr('Forgot password?')} subtitle={tr('Enter your email — we will send a link to set a new password')}>
      {forgot.isSuccess ? (
        <Messages notice={tr('If this address is registered, we have sent an email with a link.')} />
      ) : (
        <form className="auth-form" noValidate onSubmit={form.handleSubmit((v) => forgot.mutate(v))}>
          <AuthField testid="forgot-email" label={tr('Email')} type="email" autoComplete="username" error={fieldText(form.formState.errors.email?.message, 'Email')} reg={form.register('email', { onChange: () => form.clearErrors('email') })} />
          <Messages error={forgot.isError ? serverText(forgot.error) : undefined} />
          <Button type="submit" data-testid="forgot-submit" loading={forgot.isPending}>{tr('Send link')}</Button>
        </form>
      )}
      <div className="auth-links"><Link to="/app/login" data-testid="link-login">{tr('Back to sign in')}</Link></div>
    </AuthCard>
  )
}

export function Reset() {
  const { token } = useSearch({ from: '/app/reset' })
  const form = useForm<ResetSchema>({ resolver: zodResolver(ResetSchema), reValidateMode: 'onSubmit', defaultValues: { token: token ?? '', password: '', passwordConfirm: '' } })
  const e = form.formState.errors
  const reset = useMutation({ mutationFn: ({ token, password }: ResetSchema) => api('POST', '/auth/reset', { from: 'form.reset', body: { token, password } }) })
  return (
    <AuthCard spec="screen.reset" title={tr('New password')} subtitle={tr('Choose a password of at least 8 characters')}>
      {reset.isSuccess ? (
        <>
          <Messages notice={tr('Password changed. All previous sessions were signed out.')} />
          <Link className="ui-button ui-button-default ui-button-md" to="/app/login" data-testid="link-login">{tr('Sign in with the new password')}</Link>
        </>
      ) : (
        <form className="auth-form" noValidate onSubmit={form.handleSubmit((v) => reset.mutate(v))}>
          <AuthField testid="reset-password" label={tr('New password')} type="password" autoComplete="new-password" error={fieldText(e.password?.message, 'New password')} reg={form.register('password', { onChange: () => form.clearErrors('password') })} />
          <AuthField testid="reset-password2" label={tr('Repeat password')} type="password" autoComplete="new-password" error={fieldText(e.passwordConfirm?.message, 'Repeat password')} reg={form.register('passwordConfirm', { onChange: () => form.clearErrors('passwordConfirm') })} />
          <Messages error={!token ? tr('The link has no token. Open the whole link from the email.') : reset.isError ? serverText(reset.error, 'token') : undefined} />
          <Button type="submit" data-testid="reset-submit" loading={reset.isPending} disabled={!token}>{tr('Save password')}</Button>
        </form>
      )}
    </AuthCard>
  )
}

export function Verify() {
  const { token } = useSearch({ from: '/app/verify' })
  const verify = useMutation({ mutationFn: (t: string) => api('GET', `/auth/verify/${encodeURIComponent(t)}`, { from: 'confirm.panel' }) })
  const started = useRef(false)
  useEffect(() => {
    if (token && !started.current) {
      started.current = true
      verify.mutate(token)
    }
  }, [token])
  const failed = !token || verify.isError
  return (
    <AuthCard spec="screen.verify" title={tr('Email confirmation')}>
      <div data-testid="verify-state" data-state={verify.isSuccess ? 'ok' : failed ? 'fail' : 'checking'} className="auth-form">
        {verify.isSuccess && (
          <>
            <Messages notice={tr('Email confirmed. Thank you!')} />
            <Link className="ui-button ui-button-default ui-button-md" to="/app/login" data-testid="link-login">{tr('Sign in')}</Link>
          </>
        )}
        {failed && (
          <>
            <Messages error={!token ? tr('The link has no token. Open the whole link from the email.') : serverText(verify.error, 'token')} />
            <div className="auth-links"><Link to="/app/login">{tr('To sign in')}</Link><Link to="/app/signup">{tr('Sign up again')}</Link></div>
          </>
        )}
        {!failed && !verify.isSuccess && <p className="auth-sub">{tr('Checking the link…')}</p>}
      </div>
    </AuthCard>
  )
}

/** The account page of the cabinet (legacy: name, e-mail, roles, the way to the admin, sign out). */
export function Account() {
  const me = useMe()
  const qc = useQueryClient()
  const signOut = async () => {
    try {
      await api('POST', '/auth/logout', { from: 'screen.account' })
    } finally {
      setToken(null)
      qc.clear()
      location.assign('/app/login')
    }
  }
  if (me.isLoading) return <Loading what="account" />
  const u = me.data
  if (!u) return null
  return (
    <>
      <PageHeader title={tr('Your account')} description={tr('Who you are signed in as.')} />
      <Card>
        <CardContent>
          <DetailList rows={[[tr('Name'), u.name], [tr('Email'), u.email], [tr('Mention handle'), `@${u.handle}`], [tr('Roles'), u.roles.join(', ') || '—']]} />
        </CardContent>
      </Card>
      <div className="ui-page-actions" style={{ marginTop: 16 }}>
        {u.can_manage && <a className="ui-button ui-button-outline ui-button-md" href="/app/admin" data-testid="account-admin">{tr('Admin')}</a>}
        <Button variant="destructive" data-testid="account-signout" onClick={signOut}>{tr('Sign out')}</Button>
      </div>
    </>
  )
}
