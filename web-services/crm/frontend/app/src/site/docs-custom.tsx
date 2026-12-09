/**
 * `/docs/custom`: how to extend AnvilCRM with a package of your own, on the example of a "deals" package. On top an interactive diagram: every step lights
 * the parts of the system it touches (a dot runs along the arrows) and shows its code; a click on a box jumps to the first step that uses it. Below, the
 * whole guide, step after step. The code follows the real contract (backend/crates/sdk, frontend/sdk) and the notes package (packages/notes).
 */
import { Link, tr } from '@anvilcrm/web-sdk'
import { useEffect, useState } from 'react'

import { SiteFrame } from './frame.tsx'
import { CodeBlock, type Lang } from './highlight.tsx'

// --- the diagram -------------------------------------------------------------------------------------------------------------------------------------------
type BoxId = 'crate' | 'binary' | 'migrate' | 'perms' | 'api' | 'db' | 'outbox' | 'others' | 'demo' | 'web' | 'modules' | 'cabinet' | 'admin'
const W = 184
const H = 58
const BOXES: Record<BoxId, { x: number; y: number; title: string; sub: string; yours?: boolean }> = {
  crate: { x: 16, y: 60, title: 'Your crate', sub: 'packages/deals/server', yours: true },
  binary: { x: 270, y: 60, title: 'The binary', sub: 'backend/app', },
  migrate: { x: 530, y: 10, title: 'Migrations', sub: 'per module, checked' },
  perms: { x: 530, y: 90, title: 'Permissions', sub: 'written at every start' },
  api: { x: 530, y: 170, title: '/api/deals', sub: 'Scope checks the role' },
  db: { x: 800, y: 50, title: 'Postgres', sub: 'your tables' },
  outbox: { x: 800, y: 170, title: 'Event outbox', sub: 'anvil_events' },
  others: { x: 800, y: 250, title: 'Other modules', sub: 'subscribes + on_event' },
  demo: { x: 270, y: 250, title: 'POST /api/demo', sub: 'demo_data of each module' },
  web: { x: 16, y: 370, title: 'Your JSR package', sub: 'packages/deals/web', yours: true },
  modules: { x: 270, y: 370, title: 'modules.ts', sub: 'frontend/app' },
  cabinet: { x: 530, y: 330, title: 'Cabinet /app', sub: 'your section, pages, widgets' },
  admin: { x: 530, y: 410, title: 'Admin /app/admin', sub: 'your admin pages' },
}
type EdgeId = `${BoxId}-${BoxId}`
const EDGES: EdgeId[] = [
  'crate-binary', 'binary-migrate', 'binary-perms', 'binary-api', 'migrate-db', 'api-db', 'api-outbox', 'outbox-others', 'binary-demo', 'demo-db',
  'web-modules', 'modules-cabinet', 'modules-admin', 'perms-admin', 'perms-api',
]

/** The path of an arrow: out of the side of the source that faces the target, a smooth curve into the facing side of the target. */
function edgePath(id: EdgeId): string {
  const [a, b] = id.split('-') as [BoxId, BoxId]
  const s = BOXES[a]
  const t = BOXES[b]
  const dx = t.x - s.x
  const dy = t.y - s.y
  if (Math.abs(dx) >= Math.abs(dy) * 1.2) {
    const x1 = dx > 0 ? s.x + W : s.x
    const x2 = dx > 0 ? t.x : t.x + W
    const y1 = s.y + H / 2
    const y2 = t.y + H / 2
    const mid = (x1 + x2) / 2
    return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`
  }
  const x1 = s.x + W / 2
  const x2 = t.x + W / 2
  const y1 = dy > 0 ? s.y + H : s.y
  const y2 = dy > 0 ? t.y : t.y + H
  const mid = (y1 + y2) / 2
  return `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`
}

// --- the steps ---------------------------------------------------------------------------------------------------------------------------------------------
interface Step {
  key: string
  title: string
  text: string
  boxes: BoxId[]
  edges: EdgeId[]
  files: { file: string; lang: Lang; code: string }[]
}

const STEPS: Step[] = [
  {
    key: 'backend',
    title: 'Create the crate',
    text: 'The backend half is a Cargo crate that depends on anvilcrm-sdk only. It implements Module; everything but id has a default, so a module writes only what it brings.',
    boxes: ['crate'],
    edges: [],
    files: [
      {
        file: 'packages/deals/server/Cargo.toml',
        lang: 'toml',
        code: `[package]
name = "anvilcrm-deals"
version = "0.1.0"
edition = "2024"

[dependencies]
# in this repository: the workspace; outside it: anvilcrm-sdk = { git = "<the AnvilCRM repository>" }
anvilcrm-sdk.workspace = true
serde = { version = "1", features = ["derive"] }`,
      },
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub struct Deals;

#[async_trait]
impl Module for Deals {
    fn id(&self) -> &'static str {
        "deals" // the prefix of its permissions and events, its API at /api/deals
    }
    fn label(&self) -> &'static str {
        "Deals"
    }
}`,
      },
    ],
  },
  {
    key: 'migrations',
    title: 'Add the tables',
    text: 'SQL files of the package, numbered per package. At start the server runs the new ones in a transaction and refuses to start if a migration that already ran was changed.',
    boxes: ['crate', 'binary', 'migrate', 'db'],
    edges: ['crate-binary', 'binary-migrate', 'migrate-db'],
    files: [
      {
        file: 'packages/deals/server/migrations/0001_deals.sql',
        lang: 'sql',
        code: `CREATE TABLE deals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  contact_id   uuid REFERENCES contacts(id) ON DELETE SET NULL, -- a core table: allowed
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  amount_cents bigint NOT NULL DEFAULT 0,
  stage        text NOT NULL DEFAULT 'open' CHECK (stage IN ('open', 'won', 'lost')),
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deals_workspace_idx ON deals (workspace_id, created_at DESC);`,
      },
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_deals.sql"] // later: 2 => "0002_....sql", never edit one that ran
    }`,
      },
    ],
  },
  {
    key: 'permissions',
    title: 'Name the permissions',
    text: 'Workspace permissions are module.action with the roles that get them by default; admin permissions are module.model.action for the admin of the installation. The server writes both at every start.',
    boxes: ['crate', 'binary', 'perms'],
    edges: ['crate-binary', 'binary-perms'],
    files: [
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "deals.read", label: "See deals", default_roles: &Role::ALL },
            Permission { code: "deals.write", label: "Create and move deals", default_roles: &Role::ALL },
            Permission { code: "deals.delete", label: "Delete deals", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn admin_permissions(&self) -> &'static [&'static str] {
        &["deals.deals.list"]
    }`,
      },
    ],
  },
  {
    key: 'routes',
    title: 'Serve the API',
    text: 'The router is mounted at /api/deals. The Scope extractor gives the person, the workspace of the request and its permissions; the event is written in the same transaction as the data.',
    boxes: ['binary', 'api', 'perms', 'db', 'outbox'],
    edges: ['binary-api', 'perms-api', 'api-db', 'api-outbox'],
    files: [
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `    fn router(&self) -> Option<Router<AppState>> {
        Some(Router::new().route("/", get(list).post(create)).route("/admin/deals", get(admin_list)))
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "deals", label: "Deals", table: "deals" })] // the reports count it
    }
}

#[derive(Serialize, sqlx::FromRow)]
struct Deal {
    id: Uuid,
    title: String,
    amount_cents: i64,
    stage: String,
    created_at: DateTime<Utc>,
}

async fn list(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Deal>>> {
    s.require("deals.read")?; // 403 for a role without it
    let rows = sqlx::query_as("SELECT id, title, amount_cents, stage, created_at FROM deals WHERE workspace_id = $1 ORDER BY created_at DESC")
        .bind(s.workspace_id)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
struct NewDeal {
    title: String,
    amount_cents: i64,
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<NewDeal>) -> ApiResult<Response> {
    s.require("deals.write")?;
    let mut tx = state.db.begin().await?;
    let id: Uuid = sqlx::query_scalar("INSERT INTO deals (workspace_id, title, amount_cents, created_by) VALUES ($1, $2, $3, $4) RETURNING id")
        .bind(s.workspace_id)
        .bind(b.title.trim())
        .bind(b.amount_cents)
        .bind(s.viewer.id)
        .fetch_one(&mut *tx)
        .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.created", json!({ "id": id, "title": b.title })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))).into_response())
}

/// The admin of the installation: every workspace, checked by an admin permission instead of a workspace role.
async fn admin_list(State(state): State<AppState>, admin: Admin) -> ApiResult<Json<Vec<Deal>>> {
    admin.require("deals.deals.list")?;
    let rows = sqlx::query_as("SELECT id, title, amount_cents, stage, created_at FROM deals ORDER BY created_at DESC LIMIT 200")
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}`,
      },
    ],
  },
  {
    key: 'events',
    title: 'React to other modules',
    text: 'A module never calls another one. It names the events it wants; the server delivers each one from the outbox to every subscriber, in module order; a handler that fails is logged and does not stop the others.',
    boxes: ['api', 'outbox', 'others', 'crate'],
    edges: ['api-outbox', 'outbox-others'],
    files: [
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `    fn subscribes(&self) -> &'static [&'static str] {
        &["contacts.created"] // or "contacts.*", or "*"
    }
    async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> {
        // every new contact gets an open deal
        let (Some(ws), Some(id)) = (e.workspace_id, e.payload.get("id").and_then(Value::as_str)) else { return Ok(()) };
        let contact: Uuid = id.parse().map_err(|_| ApiError::bad_request("contacts.created without an id"))?;
        sqlx::query("INSERT INTO deals (workspace_id, contact_id, title) VALUES ($1, $2, 'First deal')")
            .bind(ws)
            .bind(contact)
            .execute(&state.db)
            .await?;
        Ok(())
    }`,
      },
    ],
  },
  {
    key: 'demo',
    title: 'Fill the demo',
    text: '"Try the demo" on the landing makes a workspace for the visitor and asks every module for sample data, in module order, inside one transaction.',
    boxes: ['binary', 'demo', 'db'],
    edges: ['binary-demo', 'demo-db'],
    files: [
      {
        file: 'packages/deals/server/src/lib.rs',
        lang: 'rust',
        code: `    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        for (title, cents, stage) in [("Website redesign", 1_200_000_i64, "open"), ("Support plan", 450_000, "won")] {
            sqlx::query("INSERT INTO deals (workspace_id, title, amount_cents, stage, created_by) VALUES ($1, $2, $3, $4, $5)")
                .bind(demo.workspace_id)
                .bind(title)
                .bind(cents)
                .bind(stage)
                .bind(demo.owner_id)
                .execute(&mut *tx)
                .await?;
        }
        Ok(())
    }`,
      },
    ],
  },
  {
    key: 'register',
    title: 'Add it to the build',
    text: 'The binary lists its modules: one optional dependency, one Cargo feature and one line. A module needs only the core, so any set of modules builds; the server refuses a module with a foreign key to a table of another module.',
    boxes: ['crate', 'binary'],
    edges: ['crate-binary'],
    files: [
      {
        file: 'Cargo.toml',
        lang: 'toml',
        code: `[workspace.dependencies]
anvilcrm-deals = { path = "packages/deals/server" }`,
      },
      {
        file: 'backend/app/Cargo.toml',
        lang: 'toml',
        code: `[features]
default = ["reports", "notes", "deals"]
deals = ["dep:anvilcrm-deals"]

[dependencies]
anvilcrm-deals = { workspace = true, optional = true }`,
      },
      {
        file: 'backend/app/src/main.rs',
        lang: 'rust',
        code: `    #[cfg(feature = "deals")]
    modules.push(Box::new(anvilcrm_deals::Deals));`,
      },
    ],
  },
  {
    key: 'frontend',
    title: 'Write the screens',
    text: 'The frontend half is a JSR package made with defineModule. It gets its own sidebar section: its entries never mix with the core\'s or another package\'s. Texts are English; the translations come with the package.',
    boxes: ['web', 'modules', 'cabinet'],
    edges: ['web-modules', 'modules-cabinet'],
    files: [
      {
        file: 'packages/deals/web/package.json',
        lang: 'json',
        code: `{
  "name": "@anvilcrm/deals",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": "./src/index.tsx" },
  "dependencies": { "@anvilcrm/web-sdk": "workspace:*" },
  "peerDependencies": { "react": "^19.3.1" }
}`,
      },
      {
        file: 'packages/deals/web/src/index.tsx',
        lang: 'tsx',
        code: `import { api, Card, defineModule, Page, Table, tr, useQuery, useShell } from '@anvilcrm/web-sdk'

import { ru } from './ru.ts'

interface Deal {
  id: string
  title: string
  amount_cents: number
  stage: 'open' | 'won' | 'lost'
}

function useDeals() {
  const { workspace } = useShell()
  return useQuery({ queryKey: ['deals', workspace.id], queryFn: () => api<Deal[]>('/deals') })
}

function DealList({ stage }: { stage?: Deal['stage'] }) {
  const deals = useDeals()
  const rows = (deals.data ?? []).filter((d) => !stage || d.stage === stage)
  return (
    <Table
      rows={rows}
      rowKey={(d) => d.id}
      columns={[
        { header: tr('Deal'), cell: (d) => d.title },
        { header: tr('Amount'), cell: (d) => (d.amount_cents / 100).toFixed(2) },
      ]}
    />
  )
}

const AllDeals = () => <Page title={tr('Deals')}><DealList /></Page>
const WonDeals = () => <Page title={tr('Won deals')}><DealList stage="won" /></Page>

function WonWidget() {
  const won = (useDeals().data ?? []).filter((d) => d.stage === 'won')
  return <Card title={tr('Won deals')}>{won.length}</Card>
}

export default defineModule({
  id: 'deals', // the backend module it needs: hidden when the server runs without it
  label: 'Deals',
  section: 'Sales', // its own sidebar section (default: the label)
  nav: [
    { to: '/app/deals', label: 'All deals', icon: 'deals', permission: 'deals.read' },
    { to: '/app/deals/won', label: 'Won', icon: 'chart', permission: 'deals.read' },
  ],
  routes: [
    { path: 'deals', component: AllDeals },
    { path: 'deals/won', component: WonDeals },
  ],
  widgets: [{ id: 'won', component: WonWidget, permission: 'deals.read' }],
  translations: { ru },
})`,
      },
      {
        file: 'packages/deals/web/src/ru.ts',
        lang: 'tsx',
        code: `import type { Dict } from '@anvilcrm/web-sdk'

// the Russian texts, keyed by the English ones: one entry for every tr('...') of the package
export const ru: Dict = {
  Deals: '...',
  'All deals': '...',
}`,
      },
    ],
  },
  {
    key: 'admin',
    title: 'Add admin pages',
    text: 'Pages for the administrators of the installation go into admin of defineModule. They open inside the shared admin, and only for people with the admin permission the crate named.',
    boxes: ['web', 'modules', 'admin', 'perms'],
    edges: ['web-modules', 'modules-admin', 'perms-admin'],
    files: [
      {
        file: 'packages/deals/web/src/index.tsx',
        lang: 'tsx',
        code: `function AdminDeals() {
  const list = useQuery({ queryKey: ['admin', 'deals'], queryFn: () => api<Deal[]>('/deals/admin/deals') })
  return (
    <Page title={tr('All deals')}>
      <Table rows={list.data ?? []} rowKey={(d) => d.id} columns={[{ header: tr('Deal'), cell: (d) => d.title }]} />
    </Page>
  )
}

export default defineModule({
  // ...
  admin: {
    icon: 'activity', // the menu group is the label, "Deals"
    pages: [{ path: 'deals', title: 'All deals', component: AdminDeals, permission: 'deals.deals.list' }], // /app/admin/deals
  },
})`,
      },
    ],
  },
  {
    key: 'run',
    title: 'Register and run',
    text: 'One line in modules.ts adds the screens. Start the server: it migrates deals, writes its permissions, and the cabinet shows the Sales section to every role with deals.read.',
    boxes: ['crate', 'binary', 'migrate', 'perms', 'api', 'db', 'web', 'modules', 'cabinet', 'admin'],
    edges: ['crate-binary', 'binary-migrate', 'binary-perms', 'binary-api', 'migrate-db', 'web-modules', 'modules-cabinet', 'modules-admin'],
    files: [
      {
        file: 'frontend/app/src/modules.ts',
        lang: 'tsx',
        code: `import contacts from './contacts/index.tsx' // the people and companies of the core
import deals from '@anvilcrm/deals' // or: pnpm add jsr:@vendor/deals
import notes from '@anvilcrm/notes'
import reports from '@anvilcrm/reports'

export const modules: AnvilModule[] = [contacts, notes, reports, deals]`,
      },
      {
        file: 'terminal',
        lang: 'bash',
        code: `# the frontend: link the new package
pnpm install
# the backend: build with the feature, migrate and serve
cargo run -p anvilcrm -- serve
# a build without the lab's demo people
cargo build -p anvilcrm --no-default-features --features reports,notes,deals`,
      },
    ],
  },
]

function Diagram({ step, onBox }: { step: Step; onBox: (id: BoxId) => void }) {
  return (
    <svg className="docs-diagram" viewBox="0 0 1000 480" role="img" aria-label={tr('How a package plugs into AnvilCRM')} data-testid="docs-diagram">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
        </marker>
      </defs>
      <text x="16" y="40" className="docs-diagram-lane">{tr('YOUR PACKAGE')}</text>
      <text x="270" y="40" className="docs-diagram-lane">{tr('YOUR BUILD')}</text>
      {EDGES.map((id) => {
        const on = step.edges.includes(id)
        const d = edgePath(id)
        return (
          <g key={id} className="docs-edge" data-on={on || undefined}>
            <path d={d} markerEnd="url(#arrow)" />
            {on && (
              <circle r="5" className="docs-dot">
                <animateMotion dur="1.4s" repeatCount="indefinite" path={d} />
              </circle>
            )}
          </g>
        )
      })}
      {(Object.keys(BOXES) as BoxId[]).map((id) => {
        const b = BOXES[id]
        const on = step.boxes.includes(id)
        return (
          <g
            key={id}
            className="docs-box"
            data-on={on || undefined}
            data-yours={b.yours || undefined}
            data-testid={`docs-box-${id}`}
            transform={`translate(${b.x},${b.y})`}
            role="button"
            tabIndex={0}
            onClick={() => onBox(id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onBox(id)}
          >
            <rect width={W} height={H} />
            <text x="12" y="24" className="docs-box-title">
              {tr(b.title)}
            </text>
            <text x="12" y="43" className="docs-box-sub">
              {tr(b.sub)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomPackageDocs() {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const step = STEPS[index]!
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setIndex((i) => (i + 1) % STEPS.length), 4000)
    return () => clearInterval(t)
  }, [playing])
  useEffect(() => {
    // /docs/custom#frontend opens the diagram on that step too
    const i = STEPS.findIndex((s) => `#${s.key}` === location.hash)
    if (i >= 0) setIndex(i)
  }, [])
  const go = (i: number) => {
    setPlaying(false)
    setIndex((i + STEPS.length) % STEPS.length)
  }
  const onBox = (id: BoxId) => {
    const i = STEPS.findIndex((s) => s.boxes.includes(id))
    if (i >= 0) go(i)
  }
  return (
    <SiteFrame current="docs">
      <section className="hero hero--docs ruled">
        <div className="container hero__inner">
          <p className="eyebrow">{tr('Docs')}</p>
          <h1>{tr('Your own package')}</h1>
          <p className="lead">{tr('Extend AnvilCRM without touching its code: a Cargo crate for the API and a JSR package for the screens. The example is a small "deals" package; the notes package of the repository is a complete one to copy.')}</p>
        </div>
      </section>

      <section className="section docs-tour" id="tour">
        <div className="container">
          <p className="eyebrow">{tr('Interactive')}</p>
          <h2>{tr('How a package plugs in')}</h2>
          <p className="section__lead">{tr('Pick a step, or a box of the diagram: the parts it touches light up and its code is below.')}</p>
          <div className="docs-steps" role="tablist" aria-label={tr('Steps')}>
            {STEPS.map((s, i) => (
              <button key={s.key} type="button" role="tab" aria-selected={i === index} onClick={() => go(i)} data-testid={`docs-step-${s.key}`}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {tr(s.title)}
              </button>
            ))}
          </div>
          <div className="docs-stage">
            <Diagram step={step} onBox={onBox} />
            <div className="docs-stage-text">
              <p className="docs-stage-count">
                {tr('Step {n} of {total}', { n: index + 1, total: STEPS.length })}
              </p>
              <h3 data-testid="docs-step-title">{tr(step.title)}</h3>
              <p>{tr(step.text)}</p>
              <div className="docs-stage-buttons">
                <button type="button" className="button button--sm button--outline" onClick={() => go(index - 1)} data-testid="docs-prev">
                  ← {tr('Back')}
                </button>
                <button type="button" className="button button--sm" onClick={() => go(index + 1)} data-testid="docs-next">
                  {tr('Next')} →
                </button>
                <button type="button" className="button button--sm button--outline" aria-pressed={playing} onClick={() => setPlaying((p) => !p)} data-testid="docs-play">
                  {playing ? tr('Pause') : tr('Play')}
                </button>
              </div>
            </div>
          </div>
          <div className="docs-stage-code">
            {step.files.map((f) => (
              <CodeBlock key={`${step.key}:${f.file}:${f.code.length}`} file={f.file} lang={f.lang} code={f.code} />
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="guide">
        <div className="container docs-guide">
          <h2>{tr('The whole guide')}</h2>
          <p className="section__lead">{tr('The same steps one after another, to read from the top or to copy from.')}</p>
          {STEPS.map((s, i) => (
            <article key={s.key} id={s.key} className="docs-guide-step">
              <span className="num">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h3>{tr(s.title)}</h3>
                <p>{tr(s.text)}</p>
                {s.files.map((f) => (
                  <CodeBlock key={`${f.file}:${f.code.length}`} file={f.file} lang={f.lang} code={f.code} />
                ))}
              </div>
            </article>
          ))}
          <div className="notice">
            <b>{tr('Rules of a package')}</b>
            <p>{tr('Every table has workspace_id with ON DELETE CASCADE and every query filters by it. Foreign keys only to the core tables (people and companies included), never to another module. Permission codes and event kinds start with the module id. Another module is reached only through its events and loose links.')}</p>
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container cta__inner cta__inner--single">
          <div>
            <h2>{tr('See the packages at work')}</h2>
            <p>{tr('The demo runs contacts, notes and reports: add a contact and the notes package writes a note about it.')}</p>
            <Link className="button button--lg" to="/app/demo" data-testid="docs-demo">
              {tr('Try the demo')}
            </Link>
          </div>
        </div>
      </section>
    </SiteFrame>
  )
}
