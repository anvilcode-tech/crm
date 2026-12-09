/**
 * The public landing at `/`: the sections and the look of the crm landing (web-services/crm/backend/assets/views/pages/home.html), with texts about AnvilCRM:
 * a small core and packages that extend it. Every claim is something this repository does (backend/, packages/, README.md).
 */
import { Link, tr } from '@anvilcrm/web-sdk'

import { SiteFrame } from './frame.tsx'
import { highlight } from './highlight.tsx'

/** The dashboard of the hero: one column per module of the demo build and a dashed one for the visitor's own package. */
const COLUMNS = [
  { title: 'Contacts', sub: 'packages: core module', cards: [['Ada Lovelace', 'Analytical Engines Ltd', 'new'], ['Grace Hopper', 'Compiler Works'], ['Alan Turing', 'Bletchley Park']] },
  { title: 'Notes', sub: 'packages/notes', cards: [['Call the supplier on Friday', 'Iron Man · pinned', 'pinned'], ['Contact added: Ada Lovelace', 'Automatic']] },
  { title: 'Reports', sub: 'packages/reports', cards: [['Contacts: 8', 'Activity this week: 14'], ['PDF report', 'Download']] },
] as const
const YOURS = [['Deals', 'your crate + your JSR package'], ['Won this month', 'a widget of your package']] as const

const WHY = [
  ['A fork you can never update', 'Changing the code of a CRM for one customer means every update of the CRM is a merge. Here your code lives in your own package.'],
  ['Everything in one big codebase', 'The core knows only accounts, workspaces, roles and events. Contacts, notes and reports are packages like yours.'],
  ['Modules that call each other', 'A module never imports another one. It publishes events, and any module may react to them.'],
  ['Permissions bolted on later', 'A package declares its permissions and the roles that get them; the core checks them on every request.'],
  ['A separate admin per feature', 'A package adds its pages to the shared admin of the installation, behind its own admin permissions.'],
  ['Screens that drift from the API', 'The two halves of a package (a Cargo crate and a JSR package) are versioned and installed together.'],
] as const

const FACTS = [
  ['1 binary', 'the core and every module of the build: it migrates them all and serves the API and the app'],
  ['5 packages', 'agency, tasks, invoices, notes and reports ship as examples of the same contract yours uses'],
  ['2 halves', 'a package is a Cargo crate for the API and a JSR package for the screens'],
] as const

const LOG = [
  ['14:02', 'contacts', 'contacts.created', 'notes, reports', 'done'],
  ['14:02', 'notes', 'notes.created', 'reports', 'done'],
  ['13:47', 'core', 'core.workspace_created', 'reports', 'done'],
  ['13:30', 'contacts', 'contacts.updated', 'reports', 'done'],
  ['12:58', 'notes', 'notes.deleted', 'reports', 'done'],
  ['12:41', 'deals', 'deals.won', 'your package', 'failed'],
] as const

const FLOWS = [
  ['A contact is added', 'Notes writes "Contact added: ..." into the workspace'],
  ['Anything happens', 'Reports counts it into the activity of the workspace'],
  ['A note is written', 'Reports counts it too, without knowing what a note is'],
  ['Your event is published', 'Every module that subscribes to it reacts, in order'],
] as const

const EVENTS_SNIPPET = `fn subscribes(&self) -> &'static [&'static str] {
    &["contacts.created"]
}

async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> {
    // insert "Contact added: {name}" into notes
}`

const BRINGS = [
  ['Tables and migrations', 'SQL files of its own, numbered per package; the server runs them at start and checks that a migration that ran never changes.'],
  ['Permissions', 'module.action for the workspace (with default roles) and module.model.action for the admin of the installation.'],
  ['An API', 'Routes under /api/<id>, with the Scope extractor that knows the person, the workspace and what the role may do.'],
  ['Screens', 'Its own sidebar section, pages, dashboard widgets, admin pages and translations, from one defineModule call.'],
] as const

const STEPS = [
  ['Pick the packages', 'List the crates in the Cargo features of the binary and the JSR packages in modules.ts. The core orders them by their dependencies.'],
  ['Start the server', 'One binary migrates every module, writes their permissions and serves the API; the site serves the app.'],
  ['Work in workspaces', 'Customers work at /app with the sections of every package, administrators at /app/admin.'],
] as const

const HALVES = [
  { title: 'The backend half', sub: 'a Cargo crate on anvilcrm-sdk', items: ['impl Module: id, migrations, permissions', 'routes under /api/<id>', 'events out and in (subscribes, on_event)', 'stats, demo data, admin permissions'], tint: false },
  { title: 'The frontend half', sub: 'a JSR package on @anvilcrm/web-sdk', items: ['defineModule: section, nav, routes', 'dashboard widgets', 'admin pages (useAdminCan)', 'translations (English source, ru.ts)'], tint: true },
] as const

const FAQ = [
  ['Do I have to fork AnvilCRM to add a feature?', 'No. Write a package: a crate that implements Module and a JSR package made with defineModule. Add both to your build; the core stays untouched and updates as usual.'],
  ['Can my package use the people and companies?', 'Yes: they belong to the core, so put foreign keys to contacts and contacts_companies and subscribe to their events (contacts.created, contacts.updated). A record of another package is linked as (link_kind, link_id), never by a foreign key.'],
  ['Where do the permissions of my package come from?', 'From the package itself: permissions() names them and the roles that get them by default; admin_permissions() names those of the admin. The server writes them at every start.'],
  ['What happens to a page if its backend is not in the build?', 'The cabinet hides it: the app asks /api/modules which modules the server runs and shows only their screens.'],
  ['What does the stack look like?', 'Rust (axum and sqlx, no ORM) with Postgres for the API, React with TanStack Router and Query for the app, the shared admin of the lab for /app/admin.'],
] as const

export function Landing() {
  return (
    <SiteFrame>
      <section className="hero ruled">
        <div className="container hero__inner">
          <p className="eyebrow">{tr('Open source CRM core')}</p>
          <h1>{tr('The CRM you extend instead of fork')}</h1>
          <p className="lead">{tr('A small core in Rust and React with people and companies built in, and everything else as packages you add to the build: tasks, invoices, notes, reports, and your own.')}</p>
          <div className="hero__actions">
            <Link className="button button--lg" to="/app/demo" data-testid="try-demo">
              {tr('Try the demo')}
            </Link>
            <Link className="button button--lg button--outline" to="/docs/custom" data-testid="hero-docs">
              {tr('Build a package')}
            </Link>
          </div>
          <p className="hero__promises">{tr('The demo opens a workspace of your own with sample data · no sign-up · deleted after a day')}</p>
        </div>
        <div className="container">
          <div className="screen" aria-hidden="true">
            <div className="screen__bar">
              <i />
              <i />
              <i />
              <span>anvilcrm/app</span>
            </div>
            <div className="screen__body">
              <aside className="screen__side">
                <b>AnvilCRM</b>
                <span className="is-active">{tr('Overview')}</span>
                <span>{tr('Members')}</span>
                <span>{tr('All contacts')}</span>
                <span>{tr('All notes')}</span>
                <span>{tr('Summary')}</span>
                <span>{tr('Your section')}</span>
              </aside>
              <div className="screen__main">
                <div className="screen__head">
                  <div>
                    <small>{tr('Workspace')}</small>
                    <strong>{tr('Demo shop')}</strong>
                  </div>
                  <span className="screen__new">{tr('+ Package')}</span>
                </div>
                <div className="screen__search">{tr('Search contacts, notes...')}</div>
                <div className="board">
                  {COLUMNS.map((c) => (
                    <div key={c.title} className="board__col">
                      <b>{tr(c.title)}</b>
                      <small>{c.sub}</small>
                      {c.cards.map((card) => (
                        <div key={card[0]} className="deal">
                          <strong>{tr(card[0])}</strong>
                          <small>{tr(card[1])}</small>
                          {card[2] && <span className={card[2] === 'pinned' ? 'tag tag--warn' : 'tag'}>{tr(card[2] === 'pinned' ? 'Pinned' : 'New')}</span>}
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="board__col board__col--yours">
                    <b>{tr('Your package')}</b>
                    <small>packages/deals</small>
                    {YOURS.map((card) => (
                      <div key={card[0]} className="deal">
                        <strong>{tr(card[0])}</strong>
                        <small>{tr(card[1])}</small>
                      </div>
                    ))}
                    <span className="tag tag--ok">{tr('Your code, your section')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="strip">
        <div className="container strip__inner">
          <span className="strip__label">{tr('In this build:')}</span>
          <b>{tr('Contacts')}</b>
          <b>{tr('Notes')}</b>
          <b>{tr('Reports')}</b>
          <span className="strip__label">{tr('and whatever you add')}</span>
          <Link className="strip__link" to="/docs/custom">
            {tr('How to add yours →')}
          </Link>
        </div>
      </section>

      <section className="section" id="why">
        <div className="container">
          <h2>{tr('Why a core and packages')}</h2>
          <p className="section__lead">{tr('What goes wrong when a CRM is changed for every customer, and what AnvilCRM does instead.')}</p>
          <div className="cells cells--3">
            {WHY.map(([title, text]) => (
              <article key={title} className="cell">
                <h3>{tr(title)}</h3>
                <p>{tr(text)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="features">
        <div className="container">
          <p className="eyebrow">{tr('In the box')}</p>
          <h2>{tr('A core that does the boring parts')}</h2>
          <p className="section__lead">{tr('Accounts, sessions, workspaces, roles, permissions, the event outbox and the admin of the installation are done once, in the core.')}</p>
          <div className="facts">
            {FACTS.map(([fact, text]) => (
              <div key={fact} className="fact">
                <b>{tr(fact)}</b>
                <span>{tr(text)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="events">
        <div className="container">
          <p className="eyebrow">{tr('Events')}</p>
          <h2>{tr('Modules talk through events')}</h2>
          <p className="section__lead">{tr('A module writes an event in the same transaction as its data. The server delivers it to every module that subscribes; a handler that fails is logged and does not stop the others.')}</p>
          <div className="panel" aria-hidden="true">
            <div className="log">
              <div className="log__head">
                <strong>{tr('The event outbox')}</strong>
                <small>{tr('workspace Demo shop · today')}</small>
              </div>
              <div className="log__row log__row--th">
                <span>{tr('Time')}</span>
                <span>{tr('From')}</span>
                <span>{tr('Event')}</span>
                <span>{tr('Delivered to')}</span>
                <span>{tr('Status')}</span>
              </div>
              {LOG.map((r, i) => (
                <div key={i} className="log__row">
                  <span>{r[0]}</span>
                  <span>{r[1]}</span>
                  <code>{r[2]}</code>
                  <span>{tr(r[3])}</span>
                  <span>
                    <em className={r[4] === 'done' ? 'tag tag--ok' : 'tag tag--warn'}>{r[4] === 'done' ? tr('Delivered') : tr('Failed, logged')}</em>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="flows">
        <div className="container">
          <p className="eyebrow">{tr('Reactions')}</p>
          <h2>{tr('When something happens, packages react')}</h2>
          <p className="section__lead">{tr('These run in the demo right now. Your package joins in with two methods: subscribes and on_event.')}</p>
          <div className="flows">
            <ul className="flows__list">
              {FLOWS.map(([when, then]) => (
                <li key={when} className="flow">
                  <small>{tr('When')}</small>
                  <b>{tr(when)}</b>
                  <i>→</i>
                  <span>{tr(then)}</span>
                  <em className="switch" aria-hidden="true" />
                </li>
              ))}
            </ul>
            <div className="codecard" aria-hidden="true">
              <small>packages/notes/server/src/lib.rs</small>
              <pre>
                <code>{highlight(EVENTS_SNIPPET, 'rust')}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="brings">
        <div className="container">
          <p className="eyebrow">{tr('One package')}</p>
          <h2>{tr('What a package brings')}</h2>
          <p className="section__lead">{tr('Everything a feature needs travels with it, so adding a feature is adding a package.')}</p>
          <div className="cells cells--2">
            {BRINGS.map(([title, text], i) => (
              <article key={title} className="cell cell--num">
                <span className="num">0{i + 1}</span>
                <div>
                  <h3>{tr(title)}</h3>
                  <p>{tr(text)}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="how">
        <div className="container">
          <h2>{tr('How it works')}</h2>
          <ol className="steps">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="step">
                <span className="step__number">0{i + 1}</span>
                <h3>{tr(title)}</h3>
                <p>{tr(text)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" id="packages">
        <div className="container">
          <h2>{tr('Two halves of a package')}</h2>
          <p className="section__lead">{tr('The notes package is the smallest one with every part: copy it to start yours.')}</p>
          <div className="plans">
            {HALVES.map((h) => (
              <article key={h.title} className={h.tint ? 'plan plan--tint' : 'plan'}>
                <h3>{tr(h.title)}</h3>
                <p className="plan__per">{tr(h.sub)}</p>
                <ul>
                  {h.items.map((i) => (
                    <li key={i}>{tr(i)}</li>
                  ))}
                </ul>
                <Link className={h.tint ? 'button button--lg' : 'button button--lg button--outline'} to="/docs/custom" hash={h.tint ? 'frontend' : 'backend'}>
                  {tr('Read the guide')}
                </Link>
              </article>
            ))}
          </div>
          <p className="note">{tr('The packages of this repository link through the Cargo and pnpm workspaces; the JSR packages carry their own jsr.json.')}</p>
        </div>
      </section>

      <section className="section" id="faq">
        <div className="container">
          <h2>{tr('Questions')}</h2>
          <div className="faq">
            {FAQ.map(([q, a], i) => (
              <details key={q} className="faq__item" open={i === 0 || undefined}>
                <summary>
                  {tr(q)}
                  <span>{tr('Read the answer')}</span>
                </summary>
                <p>{tr(a)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container cta__inner">
          <div>
            <h2>{tr('See it running')}</h2>
            <p>{tr('The demo gives you a workspace with contacts and notes. Add a contact and watch the notes package react.')}</p>
            <Link className="button button--lg" to="/app/demo" data-testid="cta-demo">
              {tr('Try the demo')}
            </Link>
            <Link className="cta__link" to="/docs/custom">
              {tr('Or build your own package →')}
            </Link>
          </div>
          <div className="mini" aria-hidden="true">
            {COLUMNS.map((c, i) => (
              <div key={c.title} className={i === COLUMNS.length - 1 ? 'mini__col mini__col--won' : 'mini__col'}>
                <b>{tr(c.title)}</b>
                {c.cards.map((card) => (
                  <div key={card[0]}>
                    <strong>{tr(card[0])}</strong>
                    <small>{tr(card[1])}</small>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>
    </SiteFrame>
  )
}
