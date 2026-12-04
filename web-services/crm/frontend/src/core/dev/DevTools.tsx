// Development tools in the page, only in `npm run dev`:
//  * a dev icon (bottom right, a terminal window) that opens the dev panel docked at the bottom; the panel has its own hide icon in its top-right corner (it posts a message
//    to this page) and its top edge can be dragged to change the height;
//  * a stack of icons at the right middle: the users panel (the people of the cast, packages/jsr/cast; one click logs in as that person at once, in the prototype and on the local loco backend), the  panels open beside the stack, one at a time;
//  * the review comments are the panel of the ai-comments backend (vite.config.ts): setup, add (Ctrl+C) and the board at the bottom right; the agent of the machine
//    works the sent comments through the /mcp of the backend (see ai-comments/README.md).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { avatarOf, CAST, emailOf, PASSWORD } from '@lab/cast'
import { setToken } from '../api'
import { apiMode, switchApiMode } from '../mode'

const svg = (children: ReactNode, size = 18) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const DevIcon = () => svg(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="m7 10 2.5 2.5L7 15M12 15h5" /></>, 20)
const UsersIcon = () => svg(<><circle cx="10" cy="8" r="3.2" /><path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M20 19v-1.2a3.2 3.2 0 0 0-2.4-3.1M15.5 5a3.2 3.2 0 0 1 0 6" /></>, 20)
const  ChevronRight = () => svg(<path d="M9 6l6 6-6 6" />, 16)
const Check = () => svg(<path d="M5 12l4 4 10-10" />, 14)

type Host = { call: (cmd: string, args?: unknown) => Promise<any> }
const host = () => (window as unknown as { __labDebugHost?: Host }).__labDebugHost
const remembered = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* the choice is just not kept */
  }
}

export function DevTools() {
  useEffect(() => {
    if (import.meta.env.DEV) document.documentElement.dataset.apiMode = apiMode()
  }, [])
  if (!import.meta.env.DEV) return null
  // stage mode (the cabinet talks to the loco backend): the page is the real service, so the bottom buttons go away: the dev panel icon (the terminal) is
  // not drawn, and data-api-mode="stage" on <html> hides the round "run all tests" button of the in-page test runner (prototypes/debug-panel/extension/suite.js);
  // the mode switch at the right stays, to go back to proto
  const stage = apiMode() === 'stage'
  return (
    <>
      {!stage && <DebugDock />}
      <DevPanels />
      </>
  )
}

// --- the stack of icons and the panel beside it ---------------------------------------------------------------------------------------------
function DevPanels() {
  const [users, setUsers] = useState(() => remembered('crm.devusers', '0') === '1') // hidden until asked for: it must not cover the page in the tests
  const  showUsers = (v: boolean) => {
    setUsers(v)
    remember('crm.devusers', v ? '1' : '0')
  }
  return (
    <>
      <div className="dev-tabs" data-feedback>
        <ModeSwitch />
        {<button className="dev-tab" data-testid="dev-users-show" title="Log in as…" aria-label="Show the users panel" aria-pressed={users} onClick={() => showUsers(!users)}>
          <UsersIcon />
        </button>}
        </div>
      {users && <DevUsers onHide={() => showUsers(false)} />}
    </>
  )
}

// --- the dev panel ----------------------------------------------------------------------------------------------------------------------
function DebugDock() {
  const [open, setOpen] = useState(() => remembered('crm.dock', '0') === '1')
  const clamp = (h: number) => Math.min(Math.max(h, 160), window.innerHeight - 80)
  const [height, setHeight] = useState(() => clamp(Number(remembered('crm.dock.h', '')) || Math.round(window.innerHeight * 0.64)))
  const drag = useRef<{ y: number; h: number } | null>(null)
  const set = (v: boolean) => {
    setOpen(v)
    remember('crm.dock', v ? '1' : '0')
  }
  // the hide icon of the panel (its top-right corner) asks the page to close the dock
  useEffect(() => {
    const onMessage = (e: MessageEvent) => e.data?.lab === 'hide-panel' && set(false)
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return (
    <>
      {!open && (
        <button className="dock-toggle" data-testid="debug-toggle" title="Dev panel" aria-label="Open the dev panel" onClick={() => set(true)}>
          <DevIcon />
        </button>
      )}
      {open && (
        <>
          <div
            className="dock-handle"
            style={{ bottom: height - 5 }}
            title="Drag to change the height (double click: reset)"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { y: e.clientY, h: height }
            }}
            onPointerMove={(e) => drag.current && setHeight(clamp(drag.current.h + drag.current.y - e.clientY))}
            onPointerUp={() => {
              drag.current = null
              remember('crm.dock.h', String(height))
            }}
            onDoubleClick={() => {
              const h = clamp(Math.round(window.innerHeight * 0.64))
              setHeight(h)
              remember('crm.dock.h', String(h))
            }}
          />
          <iframe className="dock" style={{ height }} src="/__panel/panel.html" title="dev panel" />
        </>
      )}
    </>
  )
}

// --- the users panel ----------------------------------------------------------------------------------------------------------------------
interface Person {
  id: string
  name: string
  email: string
  profession: string
  demo: boolean // one of the accounts and people of the real seed (the rest is the crowd)
}

/** The people of the cast as the panel lists them on the loco backend, which has no host to ask: everybody signs in with the same password. */
const castPeople = (q: string): Person[] =>
  CAST.map((p) => ({ id: p.slug, name: p.name[0], email: emailOf(p.slug), profession: p.role[0], demo: true })).filter((p) => `${p.name} ${p.email} ${p.profession}`.toLowerCase().includes(q.trim().toLowerCase()))
const slugOfEmail = (email: string) => CAST.find((p) => emailOf(p.slug) === email)?.slug

function DevUsers({ onHide }: { onHide: () => void }) {
  const open = true
  const [q, setQ] = useState('')
  const [people, setPeople] = useState<Person[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')

  useEffect(() => {
    if (!open) return
    let stale = false
    const t = setTimeout(async () => {
      if (apiMode() === 'stage') return setPeople(castPeople(q))
      const h = host()
      if (!h) return
      const [list, session] = await Promise.all([h.call('people', { q }), h.call('session')])
      if (stale) return
      setPeople(list as Person[])
      setCurrent(session?.user?.id ?? null)
    }, q ? 150 : 0)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [open, q])

  async function enter(p: Person) {
    if (busy) return
    setBusy(true)
    try {
      if (apiMode() === 'stage') {
        const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: p.email, password: PASSWORD }) })
        if (!res.ok) return setFailed(`${p.name} cannot sign in. Reload the demo data: /app/admin, Tasks, "Seed".`)
        setToken(((await res.json()) as { token: string }).token)
      } else await host()!.call('loginAs', { userId: p.id }) // the token goes to localStorage
      setCurrent(p.id)
      // a fresh load of the cabinet: nothing the last person saw is left (also when the page is the cabinet already, where a navigation would change nothing)
      window.location.assign('/app')
    } finally {
      setBusy(false)
    }
  }

  const known = (p: Person) => p.demo || !!slugOfEmail(p.email)
  const demo = people.filter(known)
  const rest = people.filter((p) => !known(p))
  const row = (p: Person) => (
    <button key={p.id} className={'dev-person' + (p.id === current ? ' on' : '')} data-testid="dev-person" data-email={p.email} disabled={busy} onClick={() => void enter(p)}>
      <span className="dev-avatar">{slugOfEmail(p.email) ? <img src={avatarOf(slugOfEmail(p.email)!) ?? ''} alt="" style={{ width: '100%', height: '100%', borderRadius: 'inherit', objectFit: 'cover' }} /> : p.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
      <span className="dev-text">
        <span className="dev-name">{p.name}</span>
        <span className="dev-sub">{p.profession || p.email}</span>
      </span>
      {p.id === current && <Check />}
    </button>
  )
  return (
    <aside className="dev-users" data-feedback data-testid="dev-users" aria-label="Log in as">
      <header>
        <UsersIcon />
        <strong>Log in as</strong>
        <span className="grow" />
        <button className="dev-icon" data-testid="dev-users-hide" title="Hide" aria-label="Hide the users panel" onClick={onHide}>
          <ChevronRight />
        </button>
      </header>
      <input data-testid="dev-users-search" placeholder="Find a person" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="dev-list">
        {failed && <div className="dev-empty" data-testid="dev-users-failed">{failed}</div>}
        {demo.length > 0 && <div className="dev-group">People</div>}
        {demo.map(row)}
        {rest.length > 0 && <div className="dev-group">Others</div>}
        {rest.map(row)}
        {people.length === 0 && <div className="dev-empty">Nobody found.</div>}
      </div>
    </aside>
  )
}

/** The backend switch: proto = MSW + Hono in the page, stage = the loco backend through traefik. Switching reloads the page and drops the session. */
function ModeSwitch() {
  const mode = apiMode()
  const next = mode === 'proto' ? 'stage' : 'proto'
  return (
    <button
      className={`dev-tab${mode === 'stage' ? ' on' : ''}`}
      data-testid="dev-api-mode"
      title={mode === 'proto' ? 'Backend: in-page prototype (MSW + Hono). Click for the real loco backend' : 'Backend: loco + postgres. Click for the in-page prototype'}
      aria-label={`API mode ${mode}, switch to ${next}`}
      onClick={() => switchApiMode(next)}
      style={{ fontSize: 11, fontWeight: 700 }}
    >
      {mode}
    </button>
  )
}
