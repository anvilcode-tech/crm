# loco_admin

The shared admin back-office API for loco apps: **`/api/admin`**, the contract of the React admin (`packages/jsr/admin`, mounted in a service frontend through `src/modules/admin/setup.ts`) and of its Hono prototype (`packages/jsr/admin/server/api.ts`).

| area | routes |
|---|---|
| session | `POST /login`, `GET /me`, `POST /logout`, `POST /logout-all` |
| users | `GET/POST /users` (`?q=&limit=&offset=`), `GET/PUT/DELETE /users/{id}`, `PUT /users/{id}/roles`, `GET /users/{id}/sessions` |
| roles, permissions | `/roles`, `/roles/{id}`, `PUT /roles/{id}/permissions`, `/permissions`, `/permissions/{id}`, `GET /access` |
| sessions | `GET /sessions`, `DELETE /sessions/{id}` |
| system tasks | `/tasks`, `/tasks/{id}`, `/tasks/{id}/run|pause|resume|cancel`, `/tasks/handlers`, `/tasks/actions`, `/tasks/actions/{name}/open|run` |

Lists answer `{ total, items }`, errors `{ "error": "<message>" }`. Every management route needs ONE permission `module.model.action` (`auth.users.list`, `system.tasks.run`, ...): 401 without a session, 403 `forbidden: <permission>` without it. The `admin` role passes every check.

It needs the service to have a loco `users` table (`id`, `pid`, `email`, `name`, `password`, `email_verified_at`, `api_key`) and the SeaORM/Postgres stack. The crate reads and writes it with raw SQL, so it does not depend on the entity types of the service. People carry their roles as names in `users.role_names` (jsonb array); the migration adds that column and `users.tokens_valid_after` when the service has not got them.

## Add it to a new service (3 steps)

1. **Dependency** (`backend/Cargo.toml` and `backend/migration/Cargo.toml`; `../packages` is mounted at `/packages` in the dev container, so the same relative path works on the host and in it):

   ```toml
   loco_admin = { path = "../../../packages/cargo/loco_admin" }            # backend/Cargo.toml
   loco_admin = { path = "../../../../packages/cargo/loco_admin" }         # backend/migration/Cargo.toml
   ```

   In `dev/compose/<service>.yaml` the backend service gets `- ../packages:/packages:ro` under `volumes` (and `-w /packages/cargo/loco_admin/src` in the `cargo watch` command).

2. **Migration** (`backend/migration/src/lib.rs`), last in the list:

   ```rust
   Box::new(loco_admin::AdminMigration),
   ```

   It creates `admin_roles`, `admin_permissions`, `admin_role_permissions`, `admin_sessions`, `admin_tasks` and seeds the roles `admin`, `moderator`, `user` and the permission catalog.

3. **Mount** (`backend/src/app.rs`):

   ```rust
   // Hooks::initializers: writes the registered permissions to the database, starts the scheduler of the system tasks
   Box::new(loco_admin::AdminInitializer),
   // Hooks::routes
   .add_route(loco_admin::routes())
   ```

The administrator is `APP_ADMIN_LOGIN` of the env (`ensure_env_admin`), with the role `admin`; it passes every check and the React admin (`canManage`) opens for it. In the React app nothing changes: in `stage` mode `/api/admin` goes to loco.

## The administrator of a deployment

`loco_admin::ensure_env_admin(ctx)` makes the administrator of a deployment from two environment variables, the same in every service: `APP_ADMIN_LOGIN` (the e-mail address that signs in) and `APP_ADMIN_PASSWORD`. Both set: at every start the account is created (confirmed, roles `admin` and `user`, the `on_user_created` hook runs) or, when it exists, made an administrator again, confirmed and its password put back when it differs. Either missing: nothing happens. A service calls it from an initializer (`initializers/app_admin.rs` in teamfind and mobile-parts); crm, realplan and service-lab have their own `OwnerInitializer` for the same two variables because the first account also needs a workspace. ai-comments (no loco_admin) reads them in its own owner initializer.

## For the service's own admin pages

```rust
// at start (Hooks::initializers / before the first request): the permissions of the service and who carries them from the start
loco_admin::register_permissions("teamfind", &[("moderation", &["list", "edit"])], &[("moderator", &["teamfind.moderation.list"])]);

// a route of the service: 401 from the extractor, 403 from `require`
async fn queue(admin: loco_admin::Admin, State(ctx): State<AppContext>) -> Result<Response, loco_admin::ApiError> {
    admin.require("teamfind.moderation.list")?;
    ...
}

// a system task of the service (the Tasks page lists it, the admin can run and schedule it)
loco_admin::register_handler(
    "reports.build",
    loco_admin::HandlerDef::new("Build the daily report", |run| async move {
        run.total(2);
        run.step("Collecting", 500).await?;   // Err(Cancelled) when the admin cancels: just use `?`
        run.step("Saving", 500).await?;
        Ok(())
    })
    .category("Data"),
);

// what the service fills itself when the admin makes an account (a workspace, a profile row...)
loco_admin::on_user_created(|ctx, user| async move { /* ... */ });
```

A service that lists the sessions of its own cabinet login calls `loco_admin::open_session(&ctx, &user, device, ip)` there and returns its token: the session then shows up in the admin and ends from it. Without it, the cabinet tokens are still accepted by the admin (no `sid` claim) and end with `users.tokens_valid_after`.

## Sessions and tokens

`POST /login` makes a row in `admin_sessions` and answers a token of loco (`{ pid, iat_ms, sid }`, the secret and the expiry of `auth.jwt` of the service), the same kind the cabinet uses: the React app keeps ONE token for the cabinet and the admin. Ending a session (`DELETE /sessions/{id}`, `POST /logout`) kills its token; "log out everywhere" and a changed password also set `users.tokens_valid_after`, so every older token dies, `sid` or not. An address that is not confirmed does not sign in.

## System tasks

A queue in `admin_tasks`, in-process on tokio (no external queue): a task has a handler (the registry above), a payload, an optional schedule (`interval` seconds, `cron` of 5 fields in UTC, `delay` once), and while it runs its `steps`, `progress`, `status` (`pending`, `in progress`, `paused`, `completed`, `cancelled`, `failed`) and `error` are written to the row, so the page reads them with plain REST. The scheduler starts with the `AdminInitializer` and starts the due tasks every second (a task is claimed with one `UPDATE`, so a second process cannot run it twice); a task found `in progress` after a restart is marked failed. Built-in handlers: `sessions.cleanup`, `demo.progress`, `demo.fail`, `deploy.config`, `email.send` (payload `{ to, subject, body }`, through the mailer of the app: Mailpit in the dev stack).

A handler can be **disabled** where it must not run: `HandlerDef::new(...).disabled("reason")`, or `.only_in(&["local", "stage"])`, which reads `DEPLOYMENT_ENV` (`local`, `stage`, `prod`; `LOCO_ENV` is `production` on staging too) and disables it anywhere else with "Not available in production" and the like. A disabled handler is still listed: `/tasks/handlers` and `/tasks/actions` carry `disabled` (the reason, or `null`), and the Tasks page of `@lab/admin` greys the card out with the reason and shows no Run. Nothing starts it: a run, a Run card or a new task of that handler answers 403 `forbidden: ... is disabled: <reason>`, and a scheduled run fails with the reason. The seed tasks of every service use `only_in(&["local", "stage"])` (`web-services/<service>/fixtures.md`).

## Tests

`cargo test` in the crate runs the unit tests (cron, permission names). The request tests live in each service (`backend/tests/requests/admin.rs`); they need the test database (the test config truncates it, never point `DATABASE_URL` at a development one):

```sh
docker compose exec -e DATABASE_URL=postgres://lab:lab@postgres:5432/realplan_test -e CARGO_TARGET_DIR=/tmp/target-test realplan-backend cargo test --test mod admin
```
