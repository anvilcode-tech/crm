# crm backend (loco + Postgres)

The JSON API, the shared admin API and the public pages of AnvilCode CRM. The cabinet is the React app in `../frontend`; the product description and the route table are in `../README.md`, the
JSON shapes in `../frontend/shared/schemas.ts` (the in-page prototype backend of the frontend answers the same).

## Layout

| path | what |
|---|---|
| `src/controllers/crm.rs` | the CRM routes under `/api/crm` (thin: read the request, call a service, answer); `auth.rs` = `/api/auth/*`; `pages.rs` = the public pages |
| `src/services/*` | the rules, one module per area: `workspaces` (organizations, workspaces, the team, the `Scope` of a request, the support view), `sales` (sellers, orders, finance), `leads`, `contacts` (search and paging), `customers`, `tasks` (timers, reminders), `products`, `price_books` (validation and the quote calculation), `documents` (quotes and documents), `support`, `automation`, `team_hub` (comments, mentions, notifications, wiki), `analytics` (distributions, overview, stats), `account` (the language, the handle), `rate`, `viewer` |
| `src/models/_entities/*` | SeaORM entities written by hand, one per table; `users.rs` is the loco account |
| `migration/` | `m20220101_000001_users`, `m20261120_000002_users_columns` (settings, role names, token cut-off), `m20261120_000003_crm` (the domain), then the tables of `loco_admin` and `rate_events` |
| `src/seed.rs` | the demo data (local stack and staging only, see below) |
| `src/initializers/` | `demo_data` (the people of the cast and their data at the start of the local stack), `owner` (the administrator of `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`), `view_engine` (Tera + Fluent + the 404) |
| `assets/views`, `assets/i18n`, `assets/static` | the Tera pages, the Fluent texts (`en-US`, `ru-RU`), the stylesheet and htmx served at `/static` |

## Domain and tables

**SaaS isolation** (`m20261202_000001_workspaces`, `src/services/workspaces.rs`): `organizations` (a client; made with its first workspace, `owner_id`), `workspaces` (name, description, currency),
`workspace_members` (`owner`, `admin`, `member`) and `workspace_invites` (an address without an account; it becomes a membership when that person signs in). Every CRM table has `workspace_id`
(cascade): a request of the cabinet names its workspace in the header `X-Workspace` (the id; without it the first workspace of the person), the `Scope` extractor checks the membership and
every service filters by it. A workspace that is not the person's answers 404 `Workspace not found`; a person without a workspace gets 409 `Create a workspace first`. The rows from before the
migration went to the organization "Shared workspace" / workspace "Shared", whose members are all the accounts (administrators as owners).

Routes of the isolation: `GET|POST /workspaces` (mine, create), `GET|PUT|DELETE /workspace` (the current one; update: owner or admin, delete: owner), `GET /team`, `POST /team/invites`
(`{email, role}`: an existing account joins at once, else an invitation), `DELETE /team/invites/{id}`, `PATCH|DELETE /team/members/{id}` (role, remove; anybody but the owner may leave).
The support view of the internal admin: `GET /admin/organizations`, `GET /admin/organizations/{id}` (workspaces, members, invitations, record counts; the `admin` role only).

**Sales** (`src/services/sales.rs`): `customers` (the former `accounts`, plus `email`, `notes`) with `customer_contacts`, `sellers` (commission percent, active), `orders` (number
`ORD-0001` per workspace, customer, seller, status `new|confirmed|paid|shipped|completed|cancelled`, `items` jsonb `{product_id?, name, quantity, unit_price}`, `total_minor`, in the currency of
the workspace) and `finance_entries` (`income|expense`, `amount_minor`, category, date, optional order). An order that reaches `paid` (or later) books its income once; a seller's revenue is
the sum of its paid orders, the commission its percent rounded down. Routes: `/customers` (+ `/{id}/contacts`, `/{id}/orders`), `/sellers`, `/orders` (`PATCH` = the status),
`GET /finance` (entries + summary: income, expense, balance, by category, by month), `/finance/entries`.

The older areas (leads, contacts, tasks with time entries and reminders, products, price books, quotes, documents, support tickets, automation rules, comments, notifications, wiki)
are the same as before, now inside a workspace. Ids are `bigserial` (the API shows them as strings).

Rules worth knowing (the texts of the errors are the legacy ones, English, `{ "error": "..." }`):
- A lead is `New` with score 0; the stages are New, Qualified, Proposal, Negotiation, Won, Lost; Won and Lost need a reason and keep it, any other stage drops it. `PATCH` is the pipeline move.
- Contacts: `GET /contacts/search` sorts by the field, then the name, then the id; the company filter is exact and case-insensitive; the company facet ignores that filter; `per_page` 1..100 (default 25), the page is clamped.
- Tasks: priorities low, medium, high; statuses todo, in_progress, done; `due_date` is `YYYY-MM-DD` or empty. Starting a timer that runs returns it; stopping when none runs is 404.
- Price books: a first tier at quantity 1, strictly increasing tiers, bundles of at least two known products; a quote takes the highest tier whose minimum is met and applies bundle rules in ascending id order, rounding discounts down (hundredths, no floating point).
- Comments: `@name` mentions (letters, digits, `_`, `-`, `.`); a mention of somebody other than the author makes a `mention` notification. The author is the signed-in person (`handle` = the part of the
  address before the `@`) unless the body names one. Notifications are read by handle (`?user_id=`, default your own); only the owner marks one read.
- `GET /api/crm/me`, `/overview` (the first screen) and `/stats` (the record counts of the current workspace) are additions of the port.

## Automation

**Events.** A trigger of the database (`m20261205_000001_integrations`) writes every new lead and every change of one into `crm_events`, so the cabinet, an import, a site form and a rule all count. The rows are also
the history of the leads in the export. Two settings of a transaction steer it: `crm.depth` (how many rules led here; from 5 on an event is history only, so two rules cannot call each other for ever) and
`crm.quiet = '1'` (an import, the demo data: history only).

**The worker** (`services/engine.rs`, started with the server by `initializers/automation.rs`, `AUTOMATION=off` stops it) takes the new events every 5 seconds, runs the rules that answer them and writes
`automation_runs`; several instances can run at once (`FOR UPDATE SKIP LOCKED`). An event is taken once. Triggers: `lead_created`, `stage_changed`, `lead_changed` (when the condition starts to hold, also for a new
lead), `lead_idle` (an open lead nobody changed for N days, once per quiet period). Actions: set the stage, assign the owner, make a task, write to Telegram, send a mail (only to a member of the workspace).

**Deliveries.** Telegram messages, mails and webhook calls wait in `deliveries`; a failure is tried again after 1, 5, 30 minutes, 2 and 12 hours. A webhook gets `{ id, event, at, lead, before }` with the header
`X-Crm-Signature: sha256=<HMAC SHA-256 of the body with the secret>`; it must be https and outside of private networks (`WEBHOOKS_PRIVATE=1` allows http and private addresses, for an own server only).
**Telegram** is asked for the presses of the "Take" button (`getUpdates`), so the CRM needs no public address for it; a bot works for one workspace. The token is kept in the database as it is and never shown.

**Site forms** (`POST /api/hooks/leads/{key}`): the fields of Tilda, Contact Form 7 and plain forms are known, the others go into the note; a request with the phone or the address of an open lead joins that lead;
120 a minute per workspace.

## Auth and the admin

`/api/auth/*` has the loco shapes of the other services (register, verify, login, logout, logout-all, forgot, reset, current, resend-verification-mail, `PUT /preferences`); the JWT is also the
HttpOnly cookie `auth_token`; every login opens a row of `admin_sessions` (`loco_admin::open_session`). Sign in and sign up limits are on in production and off in development and test
(`LOGIN_RATE_EMAIL`, `LOGIN_RATE_IP`, `LOGIN_RATE_WINDOW`, `LOGIN_RATE_SIGNUP_IP`, `LOGIN_RATE_SIGNUP_WINDOW`; `FORGOT_LIMIT_EMAIL`, `FORGOT_LIMIT_IP`). Production does not start with a `JWT_SECRET` shorter than 32 characters.
`/api/admin/*` is `packages/cargo/loco_admin` (mounted once in `src/app.rs`); the React admin is `@lab/admin` under `/app/admin`.

## Public pages

`/` (landing), `/compare` (AnvilCode CRM next to the popular CRMs), `/blog` (the articles, newest first) and `/blog/{slug}` (one article; an unknown slug is the 404 page), `/about` (who makes it,
the mission, the principles), `/contacts` (the studio's site, the mail address, GitHub issues and the demo-request form), the 404 page, `/lang/{code}`, `robots.txt`, `sitemap.xml` (every page above
and every article), `GET /api/locales`. All of them are `src/controllers/pages.rs`; the blog articles (slug, date, the blocks of the body) are its `blog` module, their texts `assets/i18n/*/blog.ftl`,
the about and contacts texts `site.ftl`, the rest `pages.ftl`. The language: `?lang=` -> the account -> the `lang` cookie -> `Accept-Language` -> English; the languages on offer are `LOCALES`
(default `en,ru`). A demo request (`POST /demo-request`, htmx, the form of `/contacts`) goes to the team's Telegram chat when `TG_BOT_API_KEY` and `TG_BOT_ID` are set (`TG_API_BASE` changes the API
address); without a key nothing is sent and the request is only logged.

## Environment

| variable | meaning |
|---|---|
| `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (32+ characters), `HOST` (the public https address), `MAILER_HOST/PORT/USER/PASSWORD` | required in production (`config/production.yaml`) |
| `APP_HOST` | the public address the links of the mails point to (development: `https://crm.service-lab.test`) |
| `AUTOMATION` | `off` = no worker in this process (the rules, messages and webhooks wait) |
| `WEBHOOKS_PRIVATE` | `1` = webhooks may use http and private addresses; never on a server with strangers as clients |
| `TG_API_BASE` | another address of the Bot API (tests) |
| `APP_ADMIN_LOGIN`, `APP_ADMIN_PASSWORD` | make (or put back) the administrator at start, in every environment |
| `DEPLOYMENT_ENV` | `local`, `stage` or `prod`: the demo data is possible only on the first two |
| `LOCALES` | offered languages, default `en,ru` |
| `SEED_LANG` | `ru` = the Russian names of the people (the start of the local stack and `cargo loco db seed`), default English |
| `SEED_CONTACTS` | the number of demo contacts, default 1000, `0` = none |
| `TG_BOT_API_KEY`, `TG_BOT_ID`, `TG_API_BASE` | the Telegram message of a demo request |

## Demo data

The people of the cast and the data for them: who has which workspace and role, what is in it and how it is loaded is in [../fixtures.md](../fixtures.md). The local stack makes them at the
start when they are missing; staging only by the two tasks "Seed: English data" / "Seed: Russian data" of the admin; production has only the administrator of the env.

## Run and test

From `dev/`: `docker compose up -d crm-backend crm-frontend` (cargo watch; `docker logs lab-dev-crm-backend-1`), `https://crm.service-lab.test`. Tests need the test database, which the run truncates
(never point `DATABASE_URL` at `crm_development`); the dev container sets `FORGOT_LIMIT_IP=0`, the limits test wants the default:

```sh
docker compose exec -e FORGOT_LIMIT_IP=10 -e DATABASE_URL=postgres://lab:<password>@postgres:5432/crm_test -e CARGO_TARGET_DIR=/tmp/target-test crm-backend cargo test
```

Request tests are in `tests/requests/` (`crm` = every domain area, `auth`, `sessions`, `limits`, `preferences`, `pages`, `admin`); the pure rules have unit tests next to them.

## Image

`Dockerfile` (the context is the repository root): `docker build -f web-services/crm/backend/Dockerfile -t crm-backend:local .`; run with `LOCO_ENV=production` (see the header of the file for the variables).
