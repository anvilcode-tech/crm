# AnvilCode CRM

An open-source CRM for small and medium businesses: leads and a sales pipeline, contacts and accounts, tasks with time tracking and reminders, a product catalog
with price books and a quote calculator, quotes and documents, a support desk, automation rules, a team hub (wiki, comments with @mentions, notifications) and
analytics. English and Russian.

**Try it:** https://crm.anvilcode.ru/demo — the whole cabinet runs in your browser on demo data, no sign-up.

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
| `packages/jsr/admin`, `packages/jsr/toast` | the shared admin UI and toasts (TypeScript) |
| `prototypes/ui` | the UI kit (shadcn-style components) |
| `prototypes/debug-panel`, `prototypes/*-plugin.js` | development-only Vite plugins (debug panel, in-page tests); not part of a production build |

## Run

The cabinet alone, on the in-page backend (no Rust, no database):

```sh
cd web-services/crm/frontend
pnpm install
pnpm dev            # http://localhost:5173/app — sign in as user@mail.com / pass
```

The full stack (stable Rust, PostgreSQL, Valkey or Redis): see [web-services/crm/backend/README.md](web-services/crm/backend/README.md) and
[web-services/crm/README.md](web-services/crm/README.md) for the API, the routes and the configuration.

Production build of the cabinet: `pnpm build` (the in-page backend is left out); the demo build: `pnpm build:demo` (into `dist-demo`, served at `/demo`).

## Status

AnvilCode CRM is developed in the open. Coming next: a scheduler, multi-step automation scenarios, notifications by e-mail and Telegram, and a plugin API
(middlewares, custom modules, integrations) so a business can extend the CRM without forking it.

## License

[MIT](LICENSE)
