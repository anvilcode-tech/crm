# How AnvilCRM grows by modules

Status: **proposal** (2026-12-08), nothing below the "Today" section is built yet. It answers three questions of the owner:

1. "Tasks and clients live inside the agency module. If I don't run an agency, I still have tasks and clients." Where does each thing belong?
2. How is a module described, configured and switched on, so that an outside module is easy to add?
3. How does somebody install an extension (from a link), on their own server and on our hosted CRM?

## Today

- A module is a Rust crate (the `Module` trait of `anvilcrm-sdk`) plus a React package (`defineModule` of `@anvilcrm/web-sdk`). A build lists them in
  `backend/app` (Cargo features + `modules.push`) and `frontend/app/src/modules.ts`.
- A module may have foreign keys only to the core and to modules in `depends_on`; anything else is a loose link (`link_kind`, `link_id`, a kind of the record
  registry) or an event. (Decided 2026-12-09: `depends_on` goes away, see "The star rule".)
- The packages (before step 5 below made people and companies a part of the core): `contacts` (people and companies), `notes`, `reports`, `agency` (its own clients, leads, projects with six stages),
  `tasks`, `invoices`.

What is wrong with it:

- **Clients are agency data.** A bakery or a marketing team has clients too, but the only "company" record is inside the agency, and contacts has no companies.
- **Leads are agency data.** A sales pipeline is useful to almost every business.
- **The agency stages are fixed** (discovery ... support); a studio wants its own: tech docs, design, MVP, e2e, deploy.
- **Links are hard-coded.** The tasks UI knows that `agency.project` lives at `/app/agency/projects/$id`; a new module would need an edit in tasks.
  Agency draws "Tasks" and "Invoices" buttons itself. Neither scales.
- **Everything in the build is on for every workspace.** A shop sees the agency menu.
- **A module has no description outside its code** (no manifest), so nothing can check what an outside module needs before it is built in.

## What other systems do (short research)

| System | A module is | Extends another module by | Installed by |
| --- | --- | --- | --- |
| Odoo | a folder with `__manifest__.py` (`depends`, `auto_install`) | `_inherit` on another model (adds fields and methods), views inherit by XPath; `sale_crm`-style bridge modules auto-install when both sides are there | the Apps page (modules already on the server), Odoo.sh builds from git |
| Frappe / ERPNext | an app (`hooks.py`, DocTypes) | `doc_events` on another app's DocTypes, Custom Fields shipped as fixtures | `bench get-app <git url>` then `install-app` per site |
| EspoCRM | a zip: `manifest.json` (name, version, `acceptableVersions`), `files/`, `scripts/` | metadata JSON merged over the core's | Administration > Extensions: upload the zip |
| Twenty (2.0, 2026) | a TypeScript app (`create-twenty-app`) with a manifest: objects, fields, views, logic, UI | custom objects in the same schema as the core ones, relations to them | from code; no-code custom objects/fields for everybody |
| HubSpot | an app (hosted by the vendor) | UI extensions into named places: `crm.record.tab`, `crm.record.sidebar`, preview; data through the API | marketplace; the code runs on HubSpot's side, sandboxed |
| Shopify | an app (hosted by the vendor) | extension points + Functions compiled to WebAssembly | app store |

The lessons we take:

1. **A small set of shared business objects that everybody extends** (Odoo's `res.partner`, Twenty's standard objects). Verticals add to them, never copy them.
2. **A manifest** with the SDK version it fits (Odoo, EspoCRM, Twenty). We drop their module dependencies (see "The star rule").
3. **Named places in the UI** (HubSpot's record tab and sidebar) instead of modules editing each other's pages.
4. **Bridges are optional**: when two modules are both present, their joint behaviour switches on (Odoo `auto_install`); our events already do most of this.
5. **Two install worlds.** Self-hosted systems install code (Frappe `get-app`, EspoCRM zip); hosted systems never run a customer's code in the shared
   process: they offer a catalogue, no-code customising, an API with webhooks, and at most sandboxed code (HubSpot serverless, Shopify Functions in WebAssembly).

## The layers

```
 Solutions (workspace templates)   "Web agency", "Bakery", "Marketing team": a set of modules + their settings + demo data
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Verticals                         agency (development projects and their stages), shop (orders, stock), marketing (campaigns, content plan)
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Base modules                      deals (pipeline), tasks, invoices, notes, files, products, reports
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Core                              accounts, workspaces, members with roles, teams and positions, people and companies, events, settings,
                                   record registry, custom fields, extension points, module switches
```

- **Core**: what every module needs to cooperate, and nothing about business.
- **Base modules**: the objects any business has. Each one is useful alone and knows nothing about the verticals.
- **Verticals**: what one kind of business adds. A vertical extends the core's records and works with the base modules when they are on (links,
  events, extension points); it never brings its own copy of a client or a task, and it never needs another module to start.
- **Solutions**: not code. A template a new workspace starts from.

### Where each thing goes

| Thing | Module | Why |
| --- | --- | --- |
| People and **companies (clients, suppliers)** | **the core** (section Contacts: tabs People and Companies; a person belongs to a company) | every business has them, and every module points at them with a real foreign key (see "The star rule") |
| **Teams and positions** of the workspace's users | **the core** (section Members: tabs Members, Teams, Positions); later salary and hour cost as fields of a member | the users and their roles are already the core's; every module (tasks, agency, shop) may count on teams without a dependency; only the list of positions differs per business |
| Leads, pipeline, won/lost | `deals` (new base module; stages are a setting of the workspace) | a bakery's wholesale buyers and an agency's leads are the same thing |
| Tasks | `tasks` (exists) | every business |
| Invoices, payments | `invoices` (exists) | every business that bills |
| Notes, files, activity on any record | `notes`, `files`, the core timeline | every business |
| **Development projects with stages** | `agency` (only this) | what makes an agency an agency |
| Orders, stock, expiry dates | `shop` (later) | a shop |
| Campaigns, content plan | `marketing` (later) | a marketing team |

So the agency becomes: **projects of a client (a company of the core) with the agency's stages, done by a team**, the director's overview of them, and its
settings (the stage template, the positions). The default template is the owner's flow:

| # | Stage | Done means |
| --- | --- | --- |
| 1 | Tech docs | the specification is agreed with the client |
| 2 | Design | the screens are approved |
| 3 | MVP | the first working version is shown |
| 4 | E2E | the journey tests pass |
| 5 | Deploy | it runs on production |
| (6) | Support | optional, never "late" |

A workspace edits the list (names, order, weights of time, which are optional) in the agency's settings. A won deal of a company makes a project ("Win" moves from the agency to deals:
deals emits `deals.won`, the agency, if switched on, offers to start a project).

**Teams in the agency.** The core holds the teams ("Team A", "Mobile team") and who is in each with which position. The agency solution fills the
positions list with the development ones: project manager, analyst, designer, frontend, backend, mobile developer, DevOps, QA engineer. The agency then:

- gives a project a team (and a manager), shown on the project page and the overview ("projects per team", "late projects per team");
- gives each stage the position that owns it (Tech docs: analyst; Design: designer; MVP: developers; E2E: QA engineer; Deploy: DevOps), so a stage has a
  responsible person from the project's team, and its "late" lands on that person and team;
- when tasks is on, a new stage can create its task for that person ("Write the tech docs", "Run the e2e journey") in the project.

A shop uses the same teams with other positions (cashier, baker, driver) and no agency at all.

## The star rule (decided 2026-12-09)

Every module depends on the core and on nothing else. There is no dependency graph between modules, so there is nothing to order, check or draw:

```
            tasks   invoices
               \     /
     agency ── CORE ── deals
               /     \
           notes      shop
```

1. **What the core holds.** Workspaces; access (accounts, members, roles, permissions, teams, positions); the record registry; events and the outbox;
   settings and module switches; extension points; custom fields; and the shared business records **people and companies**. They moved from the
   module `contacts` into the core (step 5 below) as its second part: `anvilcrm_core::parts()` is `core` and `contacts`, always in the build, before
   the modules. The part keeps the id `contacts`, so its tables, routes, permissions (`contacts.*`), events, record kinds (`contacts.person`,
   `contacts.company`) and migration history (`anvil_migrations` rows of `contacts`) did not change. "Contacts" stays a section of the sidebar, always
   on, like Members.
2. **Foreign keys only to the core.** A module may reference `workspaces`, `users`, `teams`, `contacts_companies`, `contacts_people` (with
   `ON DELETE` rules it chooses), never another module's table.
3. **Another module's record is a loose link**: a `(link_kind, link_id)` pair checked through the record registry (`records::check_link`) and drawn by
   `RecordLink`. If that module is missing or switched off, the link shows as "A record of a module that is switched off" and nothing breaks.
4. **Modules talk only through events and the extension points.** Deals emits `deals.won`; the agency, if on, reacts. Tasks adds a tab to every record;
   nobody calls another module's code or route.
5. **Parts that must share tables are one package.** If two modules cannot live without each other's tables, they are one module (or one package with
   one migration history), not two modules with a dependency.
6. **"Works with" is information, not a requirement.** A manifest may list `enhances` (the modules whose kinds it links or whose events it handles);
   the admin page System > Modules shows it as "works with". Nothing is refused because of it, and a workspace may switch any module on alone.

What it gives: any set of modules builds and runs; switching on never asks for another module; the core's migrations run first and the modules' in
any order; a self-hoster adds one link and nothing else.

## The core additions

### 1. Record registry

A module declares its kinds of records once; every other module can then link to them, show their names and open them, without knowing the module.

Built (step 3): `anvilcrm_sdk::records`, `crates/core/src/records.rs`, `frontend/sdk/src/records.tsx`.

```rust
fn record_kinds(&self) -> Vec<RecordKind> {
    vec![RecordKind {
        kind: "contacts.company",          // <module>.<thing>, checked at start (prefix, unique, `{id}` in the route)
        label: "Company",
        plural: "Companies",
        route: "/app/contacts/companies/{id}",
        permission: "contacts.read",       // who sees these records (and finds them in the picker)
        // both return id, title, subtitle; $1 the workspace, then $2 uuid[] (titles) or $2 the ILIKE pattern and $3 the limit (search)
        titles_sql: "SELECT id, name AS title, website AS subtitle FROM contacts_companies WHERE workspace_id = $1 AND id = ANY($2)",
        search_sql: "SELECT id, name AS title, website AS subtitle FROM contacts_companies WHERE workspace_id = $1 AND name ILIKE $2 ORDER BY lower(name) LIMIT $3",
    }]
}
```

- A link is a `(link_kind, link_id)` pair in the linking table (no foreign key); the name is never stored (`link_label` was dropped by tasks and
  invoices): the registry resolves it, so a renamed record shows its new name. Before storing a link a module calls `records::check_link` (400 for an
  unknown kind, a missing record, or a kind without an id).
- The core serves `GET /api/records/kinds`, `GET /api/records/search?q=&kinds=a,b` (up to 8 per kind; the record picker) and
  `GET /api/records/resolve?refs=kind:id,...` (one query per kind; a missing one says why: `module`, `forbidden` or `deleted`).
- The web SDK has `<RecordLink kind id>` (the kind, the current name, a link to the page; every link drawn in one render is resolved in one request),
  `<RecordPicker value onChange kinds|exclude>` and `useRecord`, `useRecordKinds`.
- The kinds today: `contacts.person`, `contacts.company`, `deals.deal`, `agency.project`, `agency.stage` (opens its project at the stage), `tasks.task`,
  `invoices.invoice`.
- When a module is off, its links show as "a record of a switched-off module", nothing breaks.
- `deleted` events (`contacts.company.deleted`) let the linking modules tidy up if they want.

### 2. Extension points (named places)

The web SDK gets named slots; a module fills them, the page that owns the place draws whatever is there:

| Place | Example |
| --- | --- |
| `record.tabs` (for a kind or `*`) | built: tasks adds "Tasks" to every record but a task; invoices adds "Invoices" to customers; deals adds "Deals" and agency "Projects" to companies; the agency draws the tabs of `agency.stage` inside each stage card |
| `record.sidebar` | built: invoices shows what a customer owes, is overdue with and has paid; later deals shows the open deals of a company |
| `record.actions` | built: invoices adds "New invoice" (linked, the customer filled) to a company, a person and an agency project; agency adds "Start a project" (or the project) to a won deal |
| `dashboard.widgets` | exists |
| `nav` | exists (one section per module) |
| `settings.pages` | built in step 6 as `settings` of `defineModule`: pages at `/app/settings/<path>`, listed under Settings in the sidebar (deals: Deal stages; agency: Project stages) |
| `admin.pages` | exists |

```tsx
defineModule({
  id: 'tasks',
  extends: [
    // gets { kind, id } as props; '*' is every kind but the module's own (no Tasks tab on a task)
    { place: 'record.tabs', id: 'tasks', kinds: '*', label: 'Tasks', component: RecordTasks, permission: 'tasks.read' },
  ],
})

// a record page (the owner of the places)
<Page title={company.name} actions={<RecordActions kind="contacts.company" id={company.id} />}>
  <RecordView kind="contacts.company" id={company.id}>{/* the page's own content: the first tab, "Details" */}</RecordView>
</Page>
```

Then a project page of the agency shows a Tasks tab because tasks is on, not because the agency knows tasks. `RecordView` draws the tabs (the open one
is kept as `?tab=<module>.<id>`) and the sidebar cards next to the page's own content; `RecordActions` draws the buttons. The shell gives every page the
place-fillers of the active modules (`useShell().extensions`, `useExtensions(place, kind)`). Built in step 4: the pages of a person, a company, an agency
client and an agency project draw them; the agency's `ModuleLink` buttons are gone.

### 3. Fields on someone else's record

A module may add fields to a kind of another module (Odoo's `_inherit`, Frappe's custom fields). They live in the `custom_fields jsonb` of that record
(contacts already has the column), described in a core table:

```sql
CREATE TABLE anvil_fields (
  kind text, key text, module text,        -- 'contacts.company', 'agency_kind', 'agency' (or NULL: made by a person)
  label text, type text, options jsonb,    -- text, number, money, date, select, record (a link to a kind)
  workspace_id uuid NULL,                  -- NULL: from a module, for everybody; set: a field one workspace added without code
  PRIMARY KEY (kind, key, workspace_id)
);
```

- A module declares its fields in the manifest; the core writes them at start (like permissions today).
- A workspace adds its own fields from the settings: **this is the no-code customising the hosted CRM offers**.
- The record pages and lists of the owner module draw them; filters work through the GIN index.

### 4. Module switches per workspace

```sql
CREATE TABLE anvil_workspace_modules (
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  module text,
  enabled boolean NOT NULL DEFAULT true,
  settings jsonb NOT NULL DEFAULT '{}',   -- checked against the settings schema of the manifest
  PRIMARY KEY (workspace_id, module)
);
```

- The build decides which modules **exist**; a workspace decides which it **uses** ("Settings > Modules"). A shop never sees the agency.
- Switching on needs nothing else (the star rule); a module that works with others says so in one line ("Shows invoices on your projects when Invoices is on").
- `Scope` knows the switches: a route of a switched-off module answers 404 for that workspace; events are not delivered to it for that workspace.
- Settings of a module per workspace (the agency's stages, the deals pipeline, the invoice's default currency and due days) live here instead of env variables.

### 5. Solutions

A solution is a JSON file shipped by a vertical (or the core): the modules to switch on, their settings, the custom fields, the roles and the demo data.
"New workspace" asks "What kind of business?" and applies one. The demo ("Try the demo") picks a solution too.

```json
{ "id": "web-agency", "label": "Web agency",
  "modules": ["deals", "tasks", "invoices", "notes", "agency"],
  "positions": ["Project manager", "Analyst", "Designer", "Frontend", "Backend", "Mobile", "DevOps", "QA engineer"],
  "teams": ["Web team", "Mobile team"],
  "settings": {
                "agency": { "stages": ["Tech docs", "Design", "MVP", "E2E", "Deploy", "Support"] },
                "deals": { "stages": ["New", "Qualified", "Proposal", "Negotiation"] } } }
```

### 6. Choosing the modules of a new workspace (hosted and self-hosted)

"New workspace" (and the first workspace after sign-up) asks three short questions. Every screen can be skipped; nothing is final.

1. **Name and kind of business.** Cards of the solutions: Shop, Food production (bakery, dairy), Web agency, Marketing agency, Services, and
   **Start empty** (only the core). The card shows what it switches on.
2. **Modules.** A checklist, ticked from the solution, in groups: *Base* (Deals, Tasks, Invoices, Notes, Reports), *Industry* (Agency, ...),
   later *Paid* (hosted: with the price). Each row says in one line what it adds ("Projects with stages for your clients") and, when it has any, what it
   works with ("Works with Tasks and Invoices"). Every module can be ticked alone (the star rule), so ticking never ticks anything else.
   A switch **Fill with sample data** gives a workspace to try things in.
3. **People (optional).** Invite by e-mail; the positions of the solution are already there to give.

Afterwards **Settings > Modules** (owner and admins) switches any module on or off at any time. Off hides it: its sidebar section, routes (404 for this
workspace), widgets, record tabs and events; **its data stays** and comes back when it is switched on. Links to its records show as "A record of a module
that is switched off". The core (Contacts, Members, Teams, Positions) is always on.

How it works: `anvil_workspace_modules` (above) has a row per workspace and module; `POST /api/workspaces {name, solution, modules, sample_data}` writes
them, applies the solution (positions, teams, settings) and asks the chosen modules for sample data; `GET /api/workspace` answers `modules` (the ones
on), and the shell shows only those. A workspace made before the switches existed gets every module of the build on, so nothing disappears.

### 7. The setup wizard (self-hosted, first start)

A self-hoster runs `docker compose up` and opens the address. Today the only setup is environment variables (`APP_ADMIN_LOGIN`, `DATABASE_URL`, ...);
the wizard replaces everything but the database and the secrets.

- **Setup mode.** A start with no administrator and no finished setup serves only `/setup`; every other page leads there. To stop a stranger from taking a
  fresh public server, the wizard asks for a **setup code** printed in the server log at start (Jenkins, Grafana and Gitea do the same).
  `anvilcrm setup --code` prints a new one.
- **The steps:**
  1. *Language* of the wizard and the default of the installation.
  2. *Administrator*: e-mail, name, password (skipped when `APP_ADMIN_LOGIN` is set).
  3. *Organisation*: the name of the installation, its public address (for links in mails), time zone, currency, the first day of the week.
  4. *Mail*: SMTP host, port, user, password, sender, with "Send a test mail"; or "No mail for now" (then invitations are links to copy).
  5. *Who may sign up*: **One company** (one workspace, no switcher, people only by invitation: the usual self-hosted case), **Invitation only**
     (several workspaces, made by the administrator), or **Open sign-up** (anyone; the hosted case).
  6. *The first workspace*: the same screens as "New workspace" above (kind of business, modules, sample data).
  7. *Done*: a summary and "Open the CRM".
- **Where it goes:** a core table `anvil_settings (key, value jsonb)` for the installation; the administrator changes it later in the admin
  (`/app/admin`, page "Installation"). An environment variable with the same meaning wins and the wizard shows it read-only, so a deployment
  managed by Ansible or Kubernetes keeps working. Secrets (the SMTP password) are stored encrypted with `SECRET_KEY` of the env.
- **What the wizard cannot do:** add a module that is not compiled in. It lists the modules of the build and, for the others, says
  `anvil add <link>` (or, later, "Install from link" in the admin). The build is chosen once by `anvil init`, an interactive version of the
  same idea in the terminal: it asks the kind of business and writes `modules.toml` before the first build.

So there are two levels everywhere: **the build** says which modules exist (self-hosted: `anvil init` / `anvil add`; hosted: our catalogue), **the workspace**
says which of them it uses (the screens above, then Settings > Modules).

## The manifest

Every package gets `anvil.toml` next to its `server/` and `web/`. The crate reads it (`include_str!`), so the code and the file never disagree; tools
read it without building anything.

```toml
[module]
id = "agency"
name = "Agency"
version = "0.2.0"
description = "Development projects of the clients, with your stages, and the director's view."
license = "MIT"
authors = ["AnvilCode"]
sdk = ">=0.2, <0.3"            # the anvilcrm-sdk / web-sdk versions it is built for

[enhances]                      # works with them when present (links, record tabs, events); information only, never required
                                # there is no [dependencies]: a module depends only on the core (sdk below), see "The star rule"
tasks = "*"
invoices = "*"
deals = "*"

[packages]                      # where the code is
crate = { git = "https://github.com/anvilcode-tech/anvilcrm-agency", tag = "v0.2.0", path = "server" }
web = "jsr:@anvilcrm/agency@^0.2.0"

[provides]
records = ["agency.project"]
places = ["record.tabs:contacts.company", "settings.pages"]
fields = [{ kind = "contacts.company", key = "agency_since", type = "date", label = "Client since" }]
events = ["agency.project.created", "agency.stage.done"]

[settings]                      # per workspace, JSON Schema
stages = { type = "array", default = [
  { name = "Tech docs", owner = "analyst" }, { name = "Design", owner = "designer" }, { name = "MVP", owner = "developer" },
  { name = "E2E", owner = "qa" }, { name = "Deploy", owner = "devops" }, { name = "Support", owner = "manager", optional = true } ] }
positions = { type = "array", default = ["manager", "analyst", "designer", "developer", "devops", "qa"] }   # added to the workspace's positions (core)

[trust]
level = "first-party"           # first-party | reviewed | community
```

The core refuses to start a build whose manifests disagree (an SDK range that does not match, a module id or record kind used twice, a foreign key
to another module's table) and prints why, before any migration runs.

## Installing an extension

### Self-hosted (the person owns the server)

The installation keeps one file of what it runs, `modules.toml`, and a generator writes `backend/app` (features and `modules.push`) and
`frontend/app/src/modules.ts` from it: nobody edits those by hand any more.

```bash
anvil add https://github.com/someone/anvilcrm-kanban     # or: anvil add jsr:@someone/kanban, anvil add ./my-module
anvil build                                               # checks the manifests, builds the image
anvil up                                                  # restarts; the new migrations run at start
```

- `anvil add` reads the manifest from the link, checks the SDK range, pins the version (a lock file) and shows what the module asks
  for (its permissions, its tables, the kinds it extends) before it writes anything.
- The admin page "Modules" does the same from the browser ("Install from link"): it runs the build in a builder container and restarts when the image is ready.
  A Rust build takes minutes; the page shows the log. This is Frappe's `bench get-app` and EspoCRM's upload, for compiled code.
- `anvil remove` takes a module out of the build; its tables stay (as today) until `anvil purge <module>`.
- **Built (2026-12-09): the admin page System > Modules** (`/app/admin/modules`) shows what runs: every module of the build with its version, UI,
  permissions, record kinds, handled events and each migration (applied, pending, changed, no longer in the code), the modules that left
  the build with their kept migrations, and the event outbox. "Install from link" will live on this page.

### Hosted (our CRM, many customers on one server)

**A customer's code never runs in the shared process.** One wrong or hostile module would read every customer's data. So the hosted CRM offers:

1. **The catalogue**: modules we built or reviewed are compiled into the hosted build; a workspace switches them on in "Settings > Modules". Most customers need nothing else.
2. **No-code customising**: custom fields (above), the stages of deals and projects, solutions, later custom record kinds and automations
   ("when a deal is won, create a task and an invoice").
3. **An API and webhooks** for anything else: API tokens per workspace (scoped by permissions), outgoing webhooks from the event outbox. A customer's own
   integration runs on their own server (like HubSpot and Twenty apps), and may show itself inside the CRM as an iframe card in a named place.
4. **Later, if customers ask: sandboxed plugins** in WebAssembly (wasmtime / Extism): a plugin gets an event and may call only host functions we
   give it (read and write its workspace through the same permissions, no network unless granted), with memory and time limits. This is how Shopify lets
   merchants run code; it is a large piece of work and only worth it with real demand.

A module from the community becomes available to hosted customers only after review (trust level `reviewed`). Self-hosters install whatever they like.
That is also the business: free self-hosted, paid hosting with the catalogue, paid modules and support.

## The steps to get there

Each step leaves the CRM working; Penpot boards and a journey test come with every step that changes what people see.

1. **Done (2026-12-08): teams and positions in the core**: `workspace_positions`, `workspace_members.position_id` (one position per member),
   `workspace_teams` (with a lead), `workspace_team_members`; the page Members has the tabs Members, Teams, Positions; `GET /api/workspace/teams` for every
   module. Still open: giving a task to a team.
2. **Done (2026-12-09): Contacts gets companies.** `contacts_companies` (name, kind client/prospect/supplier/partner/other, website, e-mail, phone,
   address, note, custom fields), a person's `company_id` and `job_title`; the tabs People and Companies, a company card with its people and "Add a
   person". The migration moved the text field `company` into real companies and dropped it. A person's form names a company by typing it (an unknown
   name adds it as a client). Events `contacts.company.created/updated/deleted`.
3. **Done (2026-12-09): record registry** in the SDK and the core (`record_kinds`, `/api/records/*`, `RecordLink`, `RecordPicker`). Tasks and invoices
   use it: `link_label` is dropped, their hard-coded links are gone, a task can be linked to any record on its page and a new invoice from its form
   (picking a record fills the customer). Still open: the pipeline does not open the lead of `?lead=`.
4. **Done (2026-12-09): extension points** in the web SDK (`extends` of `defineModule`; `record.tabs`, `record.sidebar`, `record.actions`;
   `RecordView`, `RecordActions`, `useExtensions`). Tasks adds a Tasks tab to every record; invoices an Invoices tab, a balance card and "New invoice" to
   customers; the agency's `ModuleLink` buttons are gone. `settings.pages` waits for its first user (step 6). Lost on the way: "New invoice" from an
   agency client no longer fills the e-mail (the registry has no e-mail yet).
5. **Done (2026-12-09): the star rule.** People and companies are the second part of the core (`backend/crates/core/src/contacts`, migrations in
   `migrations/contacts`, UI in `frontend/app/src/contacts`; the crate `anvilcrm-contacts`, the package `@anvilcrm/contacts` and the Cargo feature
   `contacts` are gone). The id stays `contacts`, so nothing migrates. `depends_on` left the SDK (`Module`, `ModuleInfo`); the server puts the
   parts of the core first and the modules in the binary's order, and refuses a module whose migration has `REFERENCES` to a table that another
   module creates (`order.rs`). The admin page System > Modules marks the core parts and shows "Works with" (the modules whose events it handles).
6. **Done (2026-12-09): Deals** (`packages/deals`): the stages of each workspace (`deal_stages`: name, order, probability; New, Qualified, Proposal,
   Negotiation by default; Settings > Deal stages, a stage with open deals cannot be removed), deals with a foreign key to a core company and person,
   an owner, a value and an expected date, open in a stage or won / lost (with a reason, reopenable). Pages: Pipeline (the numbers, a board by stage),
   All deals, one deal (`deals.deal`, with the tabs of other modules); a Deals tab on companies and people; a dashboard widget. Events
   `deals.created`, `deals.stage.changed`, `deals.won`, `deals.lost`, `deals.deleted`; tasks answers `deals.created` with a call-back task. The web SDK
   got `settings` (the `settings.pages` place). Step 7 moved the agency's leads into deals.
7. **Done (2026-12-09): the agency slims down** to development projects (`packages/agency`, migration `0002_core_companies_stages.sql`). A project
   belongs to a company of the core (`company_id`, a foreign key) and gets a team of the core (`team_id`) and a manager; a won deal starts one
   (`deal_id`, a loose link; "Start a project" on the deal page, prefilled; one project per deal). The stages come from the workspace's template
   (`agency_stage_template`: name, order, the position that owns it, a weight of time, optional; Settings > Project stages; default Tech docs
   (Analyst), Design (Designer), MVP (Backend), E2E (QA engineer), Deploy (DevOps), Support (Project manager, optional)); every project copies it into
   `agency_stages` (with ids), so a template change touches only new projects. A stage's owner is the member of the project's team with the owner
   position, or a person chosen on the stage. A stage is a record (`agency.stage`): its card on the project page carries the tabs other modules give
   it, so tasks are per stage; closing a stage emits `agency.stage.started` for the next one and tasks makes a task for its owner, due on the
   stage's date. A Projects tab on companies; the overview counts projects per team. The migration moved the agency's clients into core companies
   (and their contacts into people), its leads into deals (same ids), the links of tasks and invoices with them, and dropped `agency_clients`,
   `agency_leads`, `agency_project_stages`. Invoices now makes the 30 % advance draft on `agency.project.created` (to the project's company, linked to
   the project). Still open: the agency's UI reads
   `/api/deals/{id}` over HTTP to prefill a project and to show "Start a project" only on a won deal (the registry has no status or company of a
   record yet); the task and the invoice that the events make arrive a moment after a new project, so its page shows them after a refresh.
8. **Module switches per workspace and the new-workspace screens** (section 6): `anvil_workspace_modules`, `Scope` and the event dispatcher respect
   them, "Settings > Modules", solutions as JSON (Shop, Food production, Web agency, Marketing agency, Services, Start empty), sample data on request.
9. **The setup wizard** (section 7): setup mode with a setup code, `anvil_settings`, sign-up policy (one company / invitation only / open), mail
   settings with a test mail, the first workspace through the screens of step 8; the admin page "Installation".
10. **Manifests** (`anvil.toml`) for every package, checked at start.
11. **`anvil` CLI**: `modules.toml`, the generator, `add` / `remove` / `build`; then the admin page "Install from link" on self-hosted.
12. **Hosted extras**: custom fields from the settings, API tokens, webhooks. WebAssembly plugins only on demand.

Steps 1 to 7 fix the data model and are worth doing before more verticals; 8 to 11 are the module system; 12 is for the hosted product. Steps 8 and 9
do not depend on 5 to 7 and may come first: they answer "I do not want the agency" for every workspace at once.

## Sources

- Odoo module manifests: https://www.odoo.com/documentation/18.0/developer/reference/backend/module.html
- Odoo forum, extending `res.partner` from `base`: https://www.odoo.com/forum/help-1/issue-when-inheriting-respartner-build-fails-on-odoosh-272646
- Frappe hooks (`doc_events`, fixtures): https://docs.frappe.io/framework/user/en/python-api/hooks
- EspoCRM extension packages: https://docs.espocrm.com/administration/extensions , https://github.com/espocrm/ext-template
- Twenty apps: https://docs.twenty.com/getting-started/core-concepts/apps.md , Twenty 2.0: https://www.producthunt.com/p/twenty-crm/twenty-2-0
- HubSpot UI extensions, app card locations: https://developers.hubspot.com/docs/apps/developer-platform/add-features/ui-extensions/extension-points/app-cards/reference
- Extism (WebAssembly plugins): https://github.com/extism/extism ; plug-in architectures with WebAssembly: https://www.codecentric.de/en/knowledge-hub/blog/plug-in-architectures-webassembly
