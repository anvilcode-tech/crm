# AnvilCRM

The AnvilCode CRM (`web-services/crm`; it replaced the loco CRM of this folder on 2026-12-09): a small core that **modules** extend, without loco.
A module is a Cargo crate for the API and a JSR package for the UI. A build is the core plus a list of modules, chosen by Cargo features (backend) and
`frontend/app/src/modules.ts` (frontend). A third-party module lives in its own repository and depends only on the two SDKs.
Where modules are going (shared base modules, verticals, per-workspace switches, manifests, installing from a link): [docs/modules.md](docs/modules.md) (a proposal).

The site has three parts: `/` is the public landing, `/app` is the cabinet of the customers (their workspaces and the pages of the modules),
`/app/admin` is the admin of the installation for the administrators (the shared `@lab/admin` of `packages/jsr/admin`). The cabinet has the frame of the crm cabinet
(the ui-kit sidebar with the workspace switcher and the account block at the bottom, the top bar with breadcrumbs, language and theme) in the AnvilCode look.
The sidebar has the **Workspace** section of the core (Overview, Members), then **one section per module** (Contacts, Notes, Reports, each with its own entries), then
**Settings** with **Appearance** (`/app/appearance`): the theme (light, dark, system) and the text size (small, medium, large: `zoom` on `<html>`, kept in
`localStorage` as `anvilcrm.text-size`), for this browser and every workspace. A package never adds entries to the core's sections.

**The public pages** (`frontend/app/src/site`) are the crm landing ported to React: the same sections and look (`site.css` is the crm `main.css`, every rule
scoped under `.site` so the cabinet keeps the ui-kit look), with texts about AnvilCRM. `/docs/custom` is the guide to a package of your own on the example of a
"deals" package: an interactive diagram (each step lights the parts it touches, a dot runs along the arrows, a click on a box jumps to its step) and every
file of the package with highlighted code (`highlight.tsx`, a small tokenizer for Rust, TSX, SQL, TOML, JSON and shell, no dependency). Russian texts:
`site/ru.ts`.

**The demo** (`/app/demo`, "Try the demo"): `POST /api/demo` makes a throwaway account `demo-<id>@demo.invalid` ("Demo User", a password nobody knows) that owns
a new workspace "Demo shop", asks every module for sample data (`Module::demo_data`, in module order, one transaction; contacts adds 5 companies and 8 people, notes 3 notes)
and signs the visitor in. `/api/me` answers `demo: true` and the cabinet shows a banner (Build a package, Sign up). Each new demo deletes the demo accounts
older than a day with their workspaces; at most 500 live at once. A signed-in person is asked first, because the demo replaces the session. `DEMO=on|off`,
by default on where demo data is allowed (`DEPLOYMENT_ENV` local or stage), so off on production unless set.

```
crm/
  Cargo.toml                 one Cargo workspace for everything below
  pnpm-workspace.yaml        one pnpm workspace for everything below
  backend/
    crates/sdk               anvilcrm-sdk: the contract (Module, AppState, Scope, ApiError, events, stats)
    crates/core              anvilcrm-core: accounts, sessions, workspaces, roles and permissions, teams, the event outbox, the admin API (a module itself, id `core`),
                             and the people and companies (src/contacts, the second part of the core, id `contacts`; migrations/contacts)
    crates/server            anvilcrm-server: run(modules): check, migrate, sync permissions, dispatch events, serve
    app                      the `anvilcrm` binary: core + modules by Cargo feature
  frontend/
    sdk                      @anvilcrm/web-sdk: defineModule, api, tr, the shell context, UI blocks
    app                      @anvilcrm/app: the public pages (src/site: landing, /docs/custom), the demo, the cabinet frame (sign-in, workspaces, sidebar, dashboard, members), the people and companies of the core (src/contacts), the admin mount
  packages/
    reports/server           anvilcrm-reports: counters of every module + activity from events, JSON and PDF
    reports/web              @anvilcrm/reports: the reports page, the dashboard widget, the PDF download
    notes/server             anvilcrm-notes: the smallest module with every part of the contract (copy it to start a new one)
    notes/web                @anvilcrm/notes: its cabinet page, dashboard widget, admin page and Russian texts
    deals/server             anvilcrm-deals: the sales pipeline (stages per workspace, deals of core companies and people, won / lost)
    deals/web                @anvilcrm/deals: section Deals (Pipeline, All deals, one deal), a Deals tab on companies and people, Settings > Deal stages
    agency/server            anvilcrm-agency: a web development studio (projects of core companies, done by a core team through the workspace's stage template; the director's view); README there has the plan
    agency/web               @anvilcrm/agency: section Agency (Overview, Projects), Settings > Project stages, a Projects tab on companies, "Start a project" on a won deal, the "Late projects" widget
    tasks/server             anvilcrm-tasks: tasks for any business (assignee, due date, priority, a loose link to a record of another module)
    tasks/web                @anvilcrm/tasks: section Tasks (My tasks, All tasks: a list or a board) and the "My tasks" widget
    invoices/server          anvilcrm-invoices: numbered invoices with lines, part payments, overdue first
    invoices/web             @anvilcrm/invoices: section Invoices (the list, new, the printable invoice) and the "Overdue invoices" widget
```

**The notes package is the template of a module.** Every part of the contract, in about 400 lines:

| Part | Where in `packages/notes` |
| --- | --- |
| a table, its own migration | `server/migrations/0001_notes.sql` |
| workspace permissions and their default roles | `notes.read`, `notes.write` (every role), `notes.delete` (owner, admin) in `server/src/lib.rs` |
| workspace API (`/api/notes`) | list (pinned first), add, pin / unpin, delete; `Scope` checks the permission |
| events out | `notes.created`, `notes.deleted` through the outbox |
| events in | `contacts.created` writes an automatic note "Contact added: ..." (`source = 'event'`) |
| stats | a `TableCount`, so the reports module counts notes without knowing them |
| admin permissions and admin API (`/api/notes/admin/notes`) | `notes.notes.list`, `notes.notes.remove`; `Admin` checks them |
| its own sidebar section with two entries, two cabinet pages, a dashboard widget | `web/src/index.tsx`: section "Notes" with All notes (`/app/notes`) and Pinned (`/app/notes/pinned`); `routes`, `widgets` |
| admin page | `admin.pages`: "Notes > All notes" at `/app/admin/notes`, delete only with `notes.notes.remove` (`useAdminCan`) |
| translations | `web/src/ru.ts` |

## The stack and why

- **axum + tokio + tower-http**, no framework on top: the server is ~400 lines that we own (`backend/crates/server`).
- **sqlx, no ORM.** Every module owns its SQL and its tables; an ORM's generated entities and its single migrator are exactly what fights per-module ownership.
  The queries use the runtime API (`sqlx::query_as::<_, T>(sql)` + `#[derive(sqlx::FromRow)]`), not the `query!` macros, so a module builds
  without a database and without an `.sqlx` cache: that matters for third-party modules. A module may still use the macros with its own `cargo sqlx prepare`.
- **Our own migration runner** instead of `sqlx::migrate!`: sqlx keeps one history table for one line of versions; here every module has its own line,
  recorded in `anvil_migrations (module, version, checksum)`. Each migration runs in a transaction, an advisory lock lets one instance migrate at a time,
  and a migration whose SQL changed after it ran stops the start.
- **Sessions in Postgres** (random token, only its SHA-256 stored, HttpOnly cookie `anvilcrm_session` or `Authorization: Bearer`), argon2 passwords.
- **React 19 + TanStack Router (code-based) + TanStack Query**, Vite. Module pages are plain route specs; the shell builds the route tree.
- **The lab's ui-kit** (`frontend/app/src/styles/ui-kit.css`, the shadcn new-york markup, copied from the crm) with the AnvilCode brand on top (`brand.css`: JetBrains
  Mono, square corners, orange). The blocks of `@anvilcrm/web-sdk` (`Page`, `Card`, `Button`, `Table`, ...) draw its `ui-*` classes, so a module looks like the rest.

## The backend module contract

```rust
use anvilcrm_sdk::prelude::*;

pub struct Deals;

#[async_trait]
impl Module for Deals {
    fn id(&self) -> &'static str { "deals" }                       // routes at /api/deals, permissions deals.*, events deals.*
    fn migrations(&self) -> Vec<Migration> { migrations![1 => "0001_deals.sql"] } // from ./migrations
    fn permissions(&self) -> Vec<Permission> { vec![Permission { code: "deals.read", label: "See deals", default_roles: &Role::ALL }] }
    fn router(&self) -> Option<Router<AppState>> { Some(Router::new().route("/", get(list))) }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> { vec![Arc::new(TableCount { key: "deals", label: "Deals", table: "deals" })] }
    fn subscribes(&self) -> &'static [&'static str] { &["contacts.deleted"] }
    async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> { /* ... */ Ok(()) }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> { /* sample rows */ Ok(()) } // POST /api/demo
}

async fn list(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Deal>>> {
    s.require("deals.read")?;                                       // 403 unless the role has it
    Ok(Json(sqlx::query_as("SELECT ... FROM deals WHERE workspace_id = $1").bind(s.workspace_id).fetch_all(&state.db).await?))
}
```

The rules:

- Every table has `workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE`, and every query filters by `Scope::workspace_id`.
  `Scope` (an extractor) is the signed-in person, the workspace of the `X-Workspace` header (else their first one) and the permissions of their role.
- **The star rule**: a module depends on the core and on nothing else. Foreign keys only to the core tables (`users`, `workspaces`, `teams`, and,
  the people and companies `contacts` / `contacts_companies`), never to another module's table; the server reads the migrations at start and refuses
  a build that breaks it. A link to a record of another module is a pair of
  columns `link_kind`, `link_id` (a kind of the **record registry**, checked with `records::check_link`; its name is never stored), or an event.
- A module declares the kinds of its records in `record_kinds()` (`contacts.company`: label, route, permission, SQL for names and search); every module can
  then link to them, show them (`<RecordLink>`) and pick them (`<RecordPicker>`) without knowing the module. See [docs/modules.md](docs/modules.md).
- Modules talk through the **event outbox**: `emit(&mut *tx, workspace_id, actor, "deals.won", json!({...}))` inside the transaction of the change; the server
  hands each event to the modules whose `subscribes()` match (`deals.won`, `deals.*`, `*`). Durable (a table), shared by several instances (`SKIP LOCKED`),
  handed out once: a failing handler logs and loses that event.
- A permission is `<module id>.<action>`. New permissions get their `default_roles` once; what an installation changes later is kept.
- Errors are `ApiError` and answer `{ "error": "<English text>" }`; `ApiJson<T>` answers 422 for a body that cannot be read.
- Settings of a module are environment variables (`Config::var("DEALS_...")`).
- Custom fields: a `custom_fields jsonb` column with a GIN index (see contacts).

Switching a module off (removing it from the build) keeps its tables and its migration history; switching it back on continues from there.

### Admin permissions and admin pages of a module

Besides the workspace permissions above, a module may bring permissions of the **admin of the installation** (`/app/admin`) and its own admin pages:

```rust
fn admin_permissions(&self) -> &'static [&'static str] { &["deals.pipelines.list", "deals.pipelines.edit"] }   // `<id>.<model>.<action>`, checked at start
fn router(&self) -> Option<Router<AppState>> { Some(Router::new().route("/admin/pipelines", get(pipelines))) } // /api/deals/admin/pipelines

async fn pipelines(State(state): State<AppState>, admin: Admin) -> ApiResult<Json<Value>> {
    admin.require("deals.pipelines.list")?;                         // 401 without a session, 403 `forbidden: deals.pipelines.list`
    // not scoped to a workspace: the admin sees the whole installation
}
```

They are written at every start as **built-in** permissions (the admin cannot rename or delete them, the role `admin` has them all, an administrator gives them to
other roles on the Roles page). The `Admin` extractor is the person with their global roles and permissions (`can`, `require`, `superuser`).

## The frontend module contract

```tsx
import { api, defineModule, Page, tr, useQuery, useShell } from '@anvilcrm/web-sdk'
import { ru } from './ru.ts'

function DealsPage() {
  const { workspace } = useShell()
  const deals = useQuery({ queryKey: ['deals', workspace.id], queryFn: () => api<Deal[]>('/deals') })
  return <Page title={tr('Deals')}>...</Page>
}

export default defineModule({
  id: 'deals',                       // also the backend module it needs (`backend:` to override, null for a UI-only module)
  label: 'Deals',
  section: 'Deals',                 // its own sidebar section (default: label); modules with the same section share it
  nav: [                             // the entries of that section: the full path; the icon is one the shell knows (NavIcon)
    { to: '/app/deals', label: 'All deals', icon: 'deals', permission: 'deals.read' },
    { to: '/app/deals/won', label: 'Won', icon: 'chart', permission: 'deals.read' },
  ],
  routes: [{ path: 'deals', component: DealsPage }, { path: 'deals/$id', component: DealPage }],   // under the cabinet: /app/deals, /app/deals/$id
  widgets: [{ id: 'pipeline', component: PipelineWidget, permission: 'deals.read' }],
  extends: [                         // places on other modules' record pages, shown because this module is on
    { place: 'record.tabs', id: 'deals', kinds: ['contacts.company'], label: 'Deals', component: CompanyDeals },   // gets { kind, id }
    { place: 'record.actions', id: 'new', kinds: ['contacts.company'], component: NewDealButton, permission: 'deals.write' },
  ],
  settings: [{ path: 'deal-stages', label: 'Deal stages', component: StagesSettings, permission: 'deals.settings' }],   // /app/settings/deal-stages, under Settings
  translations: { ru },             // English text is the key; no Cyrillic outside ru.ts
})
```

The admin pages go into `admin` of `defineModule`; the shell turns every module into one extension of the shared admin (`defineAdminExtension`): a menu group
and routes at `/app/admin/<path>`, each page inside the admin's frame (`AdminPage`: sign-in gate, sidebar, breadcrumbs, "No access" without the permission, and
the menu item hidden without it). A page is a plain component made of the SDK blocks; `useAdminCan('deals.pipelines.edit')` hides what the person may not do.

```tsx
  admin: {
    group: 'Deals',                   // the menu group; an existing label (`Access`, `System`) adds to it
    icon: 'activity',                 // an icon of packages/jsr/admin/src/ui/icons.ts
    pages: [{ path: 'pipelines', title: 'Pipelines', component: Pipelines, permission: 'deals.pipelines.list' }],   // /app/admin/pipelines
  },
```

The reference is contacts: `contacts.workspaces.list`, `GET /api/contacts/admin/workspaces` and the page "Contacts by workspace" at `/app/admin/contacts`.

A module imports only `@anvilcrm/web-sdk`: it re-exports the router (`Link`, `useParams`, `useNavigate`) and the data hooks (`useQuery`, `useMutation`) so there is one copy
of each. The UI of a module whose backend module is not in the running build (`GET /api/modules`) is hidden. `useCan('deals.write')` hides what the role may not do
(the API checks it anyway).

## Adding a module to a build

- **Backend:** add the crate to `backend/app/Cargo.toml` (an optional dependency + a feature) and one `modules.push(...)` line in `backend/app/src/main.rs`.
  Another distribution is its own crate with the same few lines around `anvilcrm_server::run(modules)`.
- **Frontend:** `pnpm add jsr:@vendor/deals` (or `workspace:*` here) and one line in `frontend/app/src/modules.ts`.

Packages published to JSR: `@anvilcrm/web-sdk`, `@anvilcrm/reports`, `@anvilcrm/notes` (each has its `jsr.json`; inside this repository they link through the pnpm workspace).
Crates are not published yet (`publish = false`); outside this repository a module depends on `anvilcrm-sdk` by git.

## API of the core

Everything is under `/api`. `POST /auth/register {email, name, password}`, `POST /auth/login {email, password}` (both set the cookie and answer `{token, user}`; the
frontend keeps the token and sends it as `Authorization: Bearer`), `POST /auth/logout`, `GET /me` (the person, their workspaces and `can_admin`), `GET /modules` (the
modules of the build), `GET|POST /workspaces`, `GET|PUT /workspace` (the current one with `role` and `permissions`), `GET|POST /workspace/members`,
`DELETE /workspace/members/{user_id}`, `GET /health`. Module routes are at `/api/<module id>`.

**The record registry** (`backend/crates/core/src/records.rs`): `GET /records/kinds` (the kinds the person may see), `GET /records/search?q=&kinds=a,b`
(the record picker), `GET /records/resolve?refs=contacts.company:<id>,...` (the current names; a missing record answers `missing: module|forbidden|deleted`).

**Teams and positions** (`backend/crates/core/src/teams.rs`, the page Members with the tabs Members, Teams, Positions at `/app/members`, `/app/members/teams`,
`/app/members/positions`): a **position** is the job of a member in the workspace (one per member; the list is the workspace's own: designer, QA engineer,
cashier), a **team** groups members (a member may be in several) and may have a lead. Everybody with `core.members.view` sees them; `core.teams.manage` (owner,
admin) changes them. `GET /workspace/members` gives each member's `position_id`, `position` and `teams`; `GET|POST /workspace/positions`,
`PUT|DELETE /workspace/positions/{id}`, `PUT /workspace/members/{user_id}/position {position_id}`, `GET|POST /workspace/teams` (each team with its members and
their positions), `PUT|DELETE /workspace/teams/{id}`, `PUT|DELETE /workspace/teams/{id}/members/{user_id}`. Events `core.team.created`, `core.team.deleted`,
`core.team.member_added`, `core.team.member_removed`. A member who leaves the workspace leaves its teams. Every module may use them without a dependency
(the agency gives a project a team and each stage the position that owns it, see [docs/modules.md](docs/modules.md)). The lab's "Web agency" gets the
positions of a development studio and a Web team and a Mobile team; "Demo shop" gets shop positions and a Morning shift.

**The admin API** (`/api/admin`, `backend/crates/core/src/admin.rs`) is the contract of the shared admin (`packages/jsr/admin/server/api.ts` is the reference: the same
routes, bodies, statuses and messages): `login`, `logout`, `logout-all`, `me`, `access`, `users` (+ `/{id}/roles`, `/{id}/sessions`), `roles` (+ `/{id}/permissions`),
`permissions`, `sessions`, `tasks` (empty lists: there are no system tasks yet) and `modules` (ours, not in the shared admin: every module of the build with its
version, UI, dependencies, permissions, record kinds, handled events and its migrations against `anvil_migrations`; modules that left the build but keep
their tables; the event outbox; the page System > Modules at `/app/admin/modules`, admin permission `system.modules.list`). Its roles and permissions are **global**, apart from the roles of a workspace: a
permission is `module.model.action` (`auth.users.list`), the 22 built-in ones are written at every start, an administrator adds custom ones; the role `admin` passes every
check. The env administrator (`APP_ADMIN_LOGIN`) gets the role `admin` at every start. The cabinet and the admin share one session: signing in at `/app/login` opens
`/app/admin` too (the account menu shows "Admin" when `can_admin`), and `/app/admin/login` signs in to both.

## Staging

`https://crm.service-lab.dev` (`bootstrap/ansible/inventory/group_vars/all/apps.yml`, `stage_only`: not on production). Two images, built from the repository root by
the pipeline `main`: `crm-backend` ([backend/Dockerfile](backend/Dockerfile), the release binary, migrations at the start, port 5150; it reads `HOST` when
`APP_URL` is not set) and `crm-frontend` ([frontend/Dockerfile](frontend/Dockerfile), the vite build behind nginx, [frontend/nginx.conf](frontend/nginx.conf)), which owns
the whole host and passes `/api` to `crm-backend:5150` (`API_UPSTREAM`).

## Run locally

**In the dev stack** (`dev/compose/crm.yaml`): `docker compose up -d crm-backend crm-frontend` in `dev/`, then https://crm.service-lab.test
(database `crm_development`, WhoDB profile `crm`). The backend rebuilds on any change under `backend/` or `packages/`, vite reloads the site. The frontend
container mounts the repository's `packages/` at `/packages` (the source of `@lab/admin`, aliased by `adminCoreResolve()` in `frontend/app/vite.config.ts`).

**On the host** (without the stack):

```sh
docker run -d --name anvilcrm-pg -e POSTGRES_USER=anvil -e POSTGRES_PASSWORD=anvil -e POSTGRES_DB=anvilcrm -p 55432:5432 postgres:17-alpine
DATABASE_URL=postgres://anvil:anvil@localhost:55432/anvilcrm cargo run -p anvilcrm           # API on :5160 (serve | migrate | modules)
pnpm install && pnpm dev                                                                      # cabinet on :5173, /api proxied to :5160
```

Settings: `DATABASE_URL` (required), `PORT` (5160), `APP_URL` (cookies get `Secure` when it is https), `DEPLOYMENT_ENV` (`local` | `stage` | `prod`), `STATIC_DIR` (a built
`frontend/app/dist` served next to the API), `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD` (the administrator, created or restored at every start), `EVENTS=off`, `DEMO=on|off` (the public demo), `RUST_LOG`.

**People.** With the default feature `lab-cast` and `DEPLOYMENT_ENV` `local` or `stage`, the twelve people of the cast (`<slug>@gmail.com` / `pass`,
`packages/cargo/seed`) appear at the start, and Iron Man owns the workspace "Demo shop" (Black Widow admin, Spider Man and Hulk members) and, with the agency package, "Web agency" (the whole cast, filled with the example agency of `packages/agency`, with its tasks and invoices when those packages are in the build). Production gets only the
administrator. A build outside the lab: `cargo build -p anvilcrm --no-default-features --features contacts,reports,notes` (the `seed` path dependency still has to resolve
for Cargo; an open-source export drops the `lab-cast` feature and `backend/app/src/lab_cast.rs`).

## Not there yet

- No production Dockerfile, no pipeline, not on staging, no e2e journey.
- No system tasks behind the Tasks page of the admin, so no seed tasks ("Seed: English data" / "Seed: Russian data"); no avatars; no invitations by e-mail (members are
  added by the e-mail of an existing account); no mail at all; no account page of the cabinet.
- The admin pages of a module whose backend module is not in the build are still routed (their API answers 404; only the role `admin` sees their menu entry).
  A module cannot yet replace a core admin page or fill its slots (`pages` / `slots` of `defineAdminExtension`), nor give its admin permissions to roles by default.
- The workspace roles are global (`role_permissions` per role, not per workspace); no UI to change them.
- The landing and the docs are not in Penpot yet (they follow the crm landing boards). The demo data is English only.
- The PDF uses the built-in Helvetica: Latin-1 only, other characters print as `?` (embed a TTF font for Cyrillic).
- The modules of the old CRM (leads, customers, orders, ...) are not ported; tasks and invoices exist as new packages (`packages/tasks`, `packages/invoices`).
