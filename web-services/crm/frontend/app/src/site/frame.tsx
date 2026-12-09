/**
 * The frame of the public pages (the landing at `/`, the docs at `/docs/...`): the header with the sections, the language and the way in, and the footer.
 * In the look of the crm landing (site.css, everything under `.site`).
 */
import { getLang, getToken, LANGS, Link, setLang, tr, useLang } from '@anvilcrm/web-sdk'
import type { ReactNode } from 'react'

import './site.css'

function LangSwitch() {
  const current = useLang()
  return (
    <div className="lang" role="group" aria-label={tr('Language')} data-testid="language-switch">
      {LANGS.map((l) => (
        <button key={l} type="button" aria-pressed={l === current} data-testid={`lang-${l}`} onClick={() => l !== getLang() && setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

export function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark" aria-hidden="true">
        A
      </span>
      AnvilCRM
    </Link>
  )
}

/** `current` marks the page of the header nav (`docs`). */
export function SiteFrame({ current, children }: { current?: 'docs'; children: ReactNode }) {
  const signedIn = !!getToken()
  return (
    <div className="site" data-testid="site">
      <header className="site-header">
        <div className="container site-header__inner">
          <Brand />
          <nav className="site-nav" aria-label={tr('Main')}>
            <a href="/#features">{tr('Features')}</a>
            <a href="/#events">{tr('Events')}</a>
            <a href="/#packages">{tr('Packages')}</a>
            <a href="/#faq">{tr('FAQ')}</a>
            <Link to="/docs/custom" aria-current={current === 'docs' ? 'page' : undefined} data-testid="nav-docs">
              {tr('Docs')}
            </Link>
          </nav>
          <div className="site-header__actions">
            <LangSwitch />
            {signedIn ? (
              <Link className="site-header__link" to="/app" data-testid="landing-open">
                {tr('Open the app')}
              </Link>
            ) : (
              <Link className="site-header__link" to="/app/login" data-testid="landing-login">
                {tr('Sign in')}
              </Link>
            )}
            <Link className="button button--sm" to="/app/demo" data-testid="header-demo">
              {tr('Open the demo')}
            </Link>
          </div>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="container">
          <Brand />
          <nav className="site-footer__links" aria-label={tr('Footer')}>
            <a href="/#features">{tr('Features')}</a>
            <a href="/#events">{tr('Events')}</a>
            <a href="/#packages">{tr('Packages')}</a>
            <a href="/#faq">{tr('FAQ')}</a>
            <Link to="/docs/custom">{tr('Docs: your own package')}</Link>
            <Link to="/app/demo">{tr('Demo')}</Link>
            <Link to="/app/register">{tr('Sign up')}</Link>
            <a href="/app/admin">{tr('Admin')}</a>
            <a href="/api/health">{tr('Status')}</a>
          </nav>
          <p className="site-footer__note">© {new Date().getFullYear()} AnvilCRM · {tr('Rust · Postgres · React')}</p>
        </div>
      </footer>
    </div>
  )
}
