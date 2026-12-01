# crm backend (loco + Postgres)

The JSON API, the shared admin API and the public pages of AnvilCode CRM. The cabinet is the React app in `../frontend`; the product description and the route table are in `../README.md`, the
JSON shapes in `../frontend/shared/schemas.ts` (the in-page prototype backend of the frontend answers the same).

## Layout

| path | what |
|---|---|
| `src/controllers/crm.rs` | the CRM routes under `/api/crm` (thin: read the request, call a service, answer); `auth.rs` = `/api/auth/*`; `pages.rs` = the public pages |
| `src/services/*` | the rules, one module per area: `leads`, `contacts` (search and paging), `accounts`, `tasks` (timers, reminders), `products`, `price_books` (validation and the quote calculation), `documents` (quotes and documents), `support`, `automation`, `team_hub` (comments, mentions, notifications, wiki), `analytics` (distributions, overview, stats), `account` (the language, the handle), `rate`, `viewer` |
| `src/models/_entities/*` | SeaORM entities written by hand, one per table; `users.rs` is the loco account |
| `migration/` | `m20220101_000001_users`, `m20261120_000002_users_columns` (settings, role names, token cut-off), `m20261120_000003_crm` (the domain), then the tables of `loco_admin` and `rate_events` |
| `src/seed.rs` | the demo data (development only, see below) |
| `src/initializers/` | `demo_users` (development accounts + demo data), `owner` (the administrator of a deployment from `ADMIN_EMAIL` / `ADMIN_PASSWORD`), `view_engine` (Tera + Fluent + the 404) |
| `assets/views`, `assets/i18n`, `assets/static` | the Tera pages, the Fluent texts (`en-US`, `ru-RU`), the stylesheet and htmx served at `/static` |

## Domain and tables

One shared workspace: no row belongs to a user, every signed-in person reads and writes all of it. Ids are `bigserial` (the API shows them as strings). Tables: `leads`, `contacts`, `accounts`,
`account_contacts` (cascade on the account), `tasks`, `task_time_entries` (one running timer per task), `task_reminders`, `products`, `price_books` (entries and bundles are `jsonb`), `quotes`
(line items `jsonb`, the total is computed by the service), `documents` (optional quote; a quote with documents cannot be deleted), `support_tickets`, `automation_rules` (stored and switched,
nothing runs them: as in the legacy service), `comments`, `notifications`, `wiki_articles`.

Rules worth knowing (the texts of the errors are the legacy ones, English, `{ "error": "..." }`):
- A lead is `New` with score 0; the stages are New, Qualified, Proposal, Negotiation, Won, Lost; Won and Lost need a reason and keep it, any other stage drops it. `PATCH` is the pipeline move.
- Contacts: `GET /contacts/search` sorts by the field, then the name, then the id; the company filter is exact and case-insensitive; the company facet ignores that filter; `per_page` 1..100 (default 25), the page is clamped.
- Tasks: priorities low, medium, high; statuses todo, in_progress, done; `due_date` is `YYYY-MM-DD` or empty. Starting a timer that runs returns it; stopping when none runs is 404.
- Price books: a first tier at quantity 1, strictly increasing tiers, bundles of at least two known products; a quote takes the highest tier whose minimum is met and applies bundle rules in ascending id order, rounding discounts down (hundredths, no floating point).
- Comments: `@name` mentions (letters, digits, `_`, `-`, `.`); a mention of somebody other than the author makes a `mention` notification. The author is the signed-in person (`handle` = the part of the
  address before the `@`) unless the body names one. Notifications are read by handle (`?user_id=`, default your own); only the owner marks one read.
- `GET /api/crm/me`, `/overview` (the first screen) and `/stats` (the admin page "Workspace data") are additions of the port.

## Auth and the admin

`/api/auth/*` has the loco shapes of the other services (register, verify, login, logout, logout-all, forgot, reset, current, resend-verification-mail, `PUT /preferences`); the JWT is also the
HttpOnly cookie `auth_token`; every login opens a row of `admin_sessions` (`loco_admin::open_session`). Sign in and sign up limits are on in production and off in development and test
(`LOGIN_RATE_EMAIL`, `LOGIN_RATE_IP`, `LOGIN_RATE_WINDOW`, `LOGIN_RATE_SIGNUP_IP`, `LOGIN_RATE_SIGNUP_WINDOW`; `FORGOT_LIMIT_EMAIL`, `FORGOT_LIMIT_IP`). Production does not start with a `JWT_SECRET` shorter than 32 characters.
`/api/admin/*` is `packages/cargo/loco_admin` (mounted once in `src/app.rs`); the React admin is `@lab/admin` under `/app/admin`.

## Public pages

`/` (landing with a demo-request form: `POST /demo`, htmx), the 404 page, `/lang/{code}`, `robots.txt`, `sitemap.xml`, `GET /api/locales`. The language: `?lang=` -> the account -> the `lang` cookie ->
`Accept-Language` -> English; the languages on offer are `LOCALES` (default `en,ru`). A demo request goes to the team's Telegram chat when `TG_BOT_API_KEY` and `TG_BOT_ID` are set (`TG_API_BASE`
changes the API address); without a key nothing is sent and the request is only logged.

## Environment

| variable | meaning |
|---|---|
| `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (32+ characters), `HOST` (the public https address), `MAILER_HOST/PORT/USER/PASSWORD` | required in production (`config/production.yaml`) |
| `APP_HOST` | the public address the links of the mails point to (development: `https://crm.service-lab.test`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | make (or promote) the administrator at start, in every environment |
| `LOCALES` | offered languages, default `en,ru` |
| `SEED` | `auto` (default: fill the empty tables), `always` (wipe the CRM tables first), `off`; development only (and `cargo loco db seed`) |
| `SEED_CONTACTS` | the number of demo contacts, default 1000, `0` = none |
| `TG_BOT_API_KEY`, `TG_BOT_ID`, `TG_API_BASE` | the Telegram message of a demo request |

## Demo data

Development makes `user@mail.com` / `pass` and `admin@mail.com` / `admin` (roles admin, user) at every start and fills the empty tables: 1000 deterministic contacts, leads in every stage, tasks with a finished
and a running timer and reminders, products, two price books, quotes and documents, tickets, accounts with people, automation rules, wiki articles, comments with @mentions and their notifications.

## Run and test

From `dev/`: `docker compose up -d crm-backend crm-frontend` (cargo watch; `docker logs lab-dev-crm-backend-1`), `https://crm.service-lab.test`. Tests need the test database, which the run truncates
(never point `DATABASE_URL` at `crm_development`); the dev container sets `FORGOT_LIMIT_IP=0`, the limits test wants the default:

```sh
docker compose exec -e FORGOT_LIMIT_IP=10 -e DATABASE_URL=postgres://lab:<password>@postgres:5432/crm_test -e CARGO_TARGET_DIR=/tmp/target-test crm-backend cargo test
```

Request tests are in `tests/requests/` (`crm` = every domain area, `auth`, `sessions`, `limits`, `preferences`, `pages`, `admin`); the pure rules have unit tests next to them.

## Image

`Dockerfile` (the context is the repository root): `docker build -f web-services/crm/backend/Dockerfile -t crm-backend:local .`; run with `LOCO_ENV=production` (see the header of the file for the variables).
