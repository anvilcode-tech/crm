# AnvilCRM

An open-source, modular CRM: a small core (accounts, workspaces, roles and permissions, teams, people and companies) that **modules** extend. This build has
deals (a sales pipeline), tasks, invoices, notes, reports and agency (projects done by a team through stages: tech docs, design, MVP, tests, deploy, support).
English and Russian.

Built and maintained by [AnvilCode](https://anvilcode.ru): we build custom CRM, ERP and web services in one-week sprints, and the code is always yours.
[Order a CRM like this](https://anvilcode.ru/crm).

## Stack

- **Backend:** Rust, [axum](https://github.com/tokio-rs/axum) and [sqlx](https://github.com/launchbadge/sqlx) on PostgreSQL. Every module brings its own migrations,
  permissions, records and events; modules never point at each other's tables (links go through the record registry, news through events).
- **Frontend:** React + TypeScript, Vite, TanStack Router and Query. A module's UI is a package of the pnpm workspace that adds pages, tabs, actions,
  widgets and settings pages to the shell.

## Layout

The folders keep their paths of the AnvilCode monorepo, so relative imports work unchanged:

| folder | what |
|---|---|
| `web-services/crm/backend` | the core crates (`crates/sdk`, `crates/core`, `crates/server`) and the `anvilcrm` binary (`app`, modules chosen by Cargo features) |
| `web-services/crm/frontend` | the web SDK (`sdk`) and the app (`app`): the site, the cabinet `/app` and the admin `/app/admin` |
| `web-services/crm/packages/<module>` | each module: `server` (a Rust crate) and `web` (its UI package) |
| `web-services/crm/docs` | where modules are going (`modules.md`) |
| `packages/jsr/admin`, `packages/jsr/toast`, `packages/jsr/cast` | the shared admin UI, toasts and the test people of the development stack |
| `packages/cargo/seed` | the test people for Rust (`cast.json`); they are made only on a development or staging deployment, never with `DEPLOYMENT_ENV=prod` |

The guide to a module of your own is in the app at `/docs/custom`, and in `web-services/crm/README.md`.

## Install

On a server with Docker (Compose 2.24 or newer), git and about 4 GB of memory for the first build:

```sh
git clone https://github.com/anvilcode-tech/crm.git && cd crm
cp .env.example .env            # the address, the database password and the administrator
docker compose up -d --build    # the first build compiles the Rust backend: 10 to 20 minutes
```

Open `CRM_URL`, sign in at `/app/login` as the administrator and make the first workspace. The CRM answers plain http on `CRM_PORT`: put it behind the proxy
that has your certificate (Caddy, nginx, traefik). By default nobody can sign up (`SIGNUP=closed`): the administrator adds people at `/app/admin`.

- **Update:** `git pull && docker compose up -d --build`. The database is migrated at the start: make a backup first.
- **Backup:** `docker compose exec -T postgres pg_dump -U crm -Fc crm > crm.pgdump`
- **Own settings:** `compose.override.yaml` next to `compose.yaml`; git ignores it.

Everything is built from this repository and public packages (crates.io, npm).

## Run for development

```sh
docker run -d --name anvilcrm-pg -e POSTGRES_USER=anvil -e POSTGRES_PASSWORD=anvil -e POSTGRES_DB=anvilcrm -p 55432:5432 postgres:17-alpine
cd web-services/crm
DATABASE_URL=postgres://anvil:anvil@localhost:55432/anvilcrm cargo run -p anvilcrm    # the API on :5160 (serve | migrate | modules)
pnpm install && pnpm dev                                                               # the site on :5173, /api proxied to :5160
```

## License

MIT, see [LICENSE](LICENSE). Free to use, change and sell. Paid: modules made for you, and support.
