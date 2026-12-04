# AnvilCode CRM

An open-source CRM for small and medium businesses: leads and a sales pipeline, contacts and accounts, tasks with time tracking and reminders, a product catalog
with price books and a quote calculator, quotes and documents, a support desk, automation rules, a team hub (wiki, comments with @mentions, notifications),
analytics, and projects with roadmaps. English and Russian.

**Try it:** https://crm.anvilcode.ru/demo · **Source:** https://github.com/anvilcode-tech/crm — the whole cabinet runs in your browser on demo data, no sign-up.

Built and maintained by [AnvilCode](https://anvilcode.ru) — we build custom CRM, ERP and web services in one-week sprints, and the code is always yours.
[Order a CRM like this](https://anvilcode.ru/crm).

## Stack

- **Backend:** [loco](https://loco.rs) (Rust, axum, SeaORM) + PostgreSQL, Valkey/Redis for background jobs; Tera + htmx for the public landing.
- **Cabinet:** React + TypeScript, Vite, TanStack Router and Query, zod schemas shared with the in-page backend.
- **In-page backend:** a Hono app behind an MSW service worker answers the same API inside the browser. It powers the public demo and lets you build
  screens with no server running.

## Layout

The folders keep their paths of the AnvilCode monorepo, so relative imports work unchanged:

| folder | what |
|---|---|
| `web-services/crm/backend` | the loco application: the JSON API under `/api/crm`, auth, the admin API, mails, the landing |
| `web-services/crm/frontend` | the React cabinet (`src/`), the in-page backend (`server/`, `mocks/`), the shared schemas (`shared/`) |
| `packages/cargo/loco_admin` | the shared admin API of our loco services (users, roles, tasks, mails) |
| `packages/cargo/observability` | JSON logs, OpenTelemetry traces and RED metrics for loco |
| `packages/cargo/seed`, `packages/jsr/cast` | the fixed test users of the development stack (names and e-mails, `cast.json`), for Rust and for TypeScript; their pictures (`packages/cargo/seed/avatars`) are internal and must not be in this repository |
| `packages/jsr/admin`, `packages/jsr/toast` | the shared admin UI and toasts (TypeScript) |
| `prototypes/ui` | the UI kit (shadcn-style components) |
| `prototypes/debug-panel`, `prototypes/*-plugin.js` | development-only Vite plugins (debug panel, in-page tests); not part of a production build |

## Install

On a server with Docker (Compose 2.24 or newer), git and about 4 GB of memory for the first build:

```sh
git clone https://github.com/anvilcode-tech/crm.git && cd crm
cp .env.example .env            # the address, the secrets and the administrator
docker compose up -d --build    # the first build compiles the Rust backend: 10 to 20 minutes
```

Open `CRM_URL`, sign in as the administrator and make the first workspace. The CRM answers plain http on `CRM_PORT`: put it behind the proxy that has your certificate (Caddy, nginx, traefik).
By default only invited people can sign up (`SIGNUP`).

- **Update:** `git pull && docker compose up -d --build`. The database is migrated at the start: make a backup first.
- **Backup:** `docker compose exec -T postgres pg_dump -U crm -Fc crm > crm.pgdump`
- **Own settings:** `compose.override.yaml` next to `compose.yaml`; git ignores it.

Everything is built from this repository and public packages (crates.io, npm): our shared crates and packages are in `packages/`, nothing comes from a private registry.

## Run for development

The cabinet alone, on the in-page backend (no Rust, no database):

```sh
cd web-services/crm/frontend
pnpm install
pnpm dev            # http://localhost:5173/app/demo: the demo, signed in as the "Demo User"
```

`http://localhost:5173/app` in another tab is the same cabinet for development, with the test users of
`packages/cargo/seed/cast.json` (`<slug>@gmail.com` / `pass`).

The full stack (stable Rust, PostgreSQL, Valkey or Redis): see [web-services/crm/backend/README.md](web-services/crm/backend/README.md) and
[web-services/crm/README.md](web-services/crm/README.md) for the API, the routes and the configuration.

Production build of the cabinet: `pnpm build` (the in-page backend is left out); the demo build: `pnpm build:demo` (into `dist-demo`, served at `/demo`).

## Status

AnvilCode CRM is developed in the open. It has automation rules that run, leads from site forms, messages to Telegram and by e-mail,
webhooks, CSV import and a full export. Coming next: multi-step scenarios and a plugin API (middlewares, custom modules, integrations) so a business can extend the CRM without forking it.

## License

[MIT](LICENSE)
