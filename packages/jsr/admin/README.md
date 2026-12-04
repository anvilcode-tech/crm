# @lab/admin: the admin back office shared by every service (a JSR package)

A React copy of the real shared admin (`packages/admin_ui` + `packages/admin_api`), written once and used by `teamfind`, `mobile-parts` and `realplan`
(and by every later service). It is a **JSR package** (`jsr.json`: name `@lab/admin`, explicit exports, `jsr publish --dry-run` passes), so a service can take it from the repository by path (alias, see below) or install it from JSR (`npx jsr add @lab/admin`), and it **is extended, not copied**: see "Extend it" below. The core is the same everywhere: the users, roles, permissions, sessions and system tasks pages, the shadcn/ui new-york look of
`packages/ui_kit`, and the in-browser backend that answers `/api/admin/*`. A service adds **its own menu groups and its own pages** on top
(teamfind: "Trust and safety" > Moderation). Back offices have no per-service design (root `CLAUDE.md`); the one design is the Penpot file `admin`.

```
jsr.json   the package: name, version, the exports of every module a service imports, the npm dependencies (`npx jsr publish --dry-run` checks the types)
src/       the frontend: extend.tsx (defineAdminExtension, slots, page overrides), ui/ (components named like shadcn's), pages/ (the core pages), layout.tsx (shell, gate, menu), nav.ts (extendAdminNav), routes.ts (adminRoutes),
           api.ts (the JSON types and hooks of /api/admin), host.ts (what the app gives: configureAdmin), ru.ts (the Russian texts), admin.css (GENERATED, see below), styles.ts (the same CSS as a string for JSR: `ADMIN_CSS`, `installAdminStyles()`)
server/    the backend of the page: api.ts (createAdminApi: the Hono routes), tasks.ts (the system-task engine), seed.ts (default roles, demo tasks, canManage), types.ts
tools/     missing-ru.mjs (the keys of the admin without a Russian text), build-css.mjs (admin.css -> src/styles.ts)
vite.js    the Vite settings an app needs (`resolve: adminCoreResolve()`)
```

## Use it in an app (the steps teamfind, mobile-parts and realplan followed)

1. **Vite and TypeScript.** `vite.config.ts`: `resolve: adminCoreResolve()` (import it from `../admin-core/vite.js`): the alias `@lab/admin` = `src/`, `@lab/admin-server` = `server/`, and `dedupe` makes
   the files of this folder use the app's own copy of react, tanstack, zod and hono (two Reacts break hooks; the apps pin the same versions). `tsconfig.json`: the same names in
   `paths` (copy the block from teamfind's: the packages point at the exact files the app itself resolves, so the types stay one), `"../admin-core"` in `include`.
2. **The adapter** (`src/admin-setup.ts`, imported first by `src/main.tsx`): `configureAdmin({ tr, useLang, saveVisitorLang, useLocale, api, ApiError, getToken, setToken, themeKey })`.
   The admin uses the app's translation, its language, its ONE fetch and its bearer token (so signing in at `/app/login` lets the same person into `/app/admin`).
   Also `import '@lab/admin/admin.css'` in `main.tsx` and, in `src/i18n/index.ts`, `{ ...ADMIN_RU, ...RU_PORTED, ...RU_EXTRA }` (`import { ADMIN_RU } from '@lab/admin/ru'`).
3. **Routes.** `root.addChildren([..., ...adminRoutes(root), yourOwnAdminRoutes])`. The admin has its own frame: the app draws no header or sidebar of its own on `/app/admin*`.
4. **The backend** (`server/admin.ts`): `createAdminApi<UserRow>({ tables, nextId, run, save, sleep, isConfirmed, createUser, deleteAccount, afterPatch? })` (see `server/types.ts`, `AdminBackendHost`),
   then `app.route('/admin', api.app)`. The store needs: user rows with `roleNames: string[]`, session rows of `AdminSessionRow` (`sid`, `device`, `ip`, `lastActive`), and the tables `roles`,
   `permissions` and the system tasks (`AdminTables`; if the app already has a `tasks` table, keep them in `system_tasks` and give `tables` an adapter, realplan does). The repo exposes its trace runner as `repo.run`
   (every call of the admin is a `db` event). Seed: `ensureDefaultRoles(tables, nextId)` and `scheduledTask(...)` (`server/seed.ts`); the people of the cast and `PROTO_ADMIN` (`@lab/cast`). Raise the store `VERSION`.
5. **A link to the admin** in the account menu for a person with `user.canManage` (`canManage` of `server/seed.ts` in the user the server sends).

## Extend it

A service never edits a core file: it registers **one extension object** at the start of the app (before the first admin page renders; teamfind: `src/modules/admin/teamfind.ts`, imported by `__root.tsx`):

```tsx
import { defineAdminExtension } from '@lab/admin'

defineAdminExtension({
  name: 'shop', // a second registration under the same name replaces the first (hot reload)
  nav: [{ label: 'Shop', icon: 'package', items: [{ label: 'Orders', href: '/app/admin/orders', permission: 'shop.orders.list' }] }],
  routes: (root) => [createRoute({ getParentRoute: () => root, path: '/app/admin/orders', component: Orders })], // code-based route trees
  pages: { users: ({ Core }) => <><Banner /><Core /></> }, // wrap (render Core) or replace (do not) a core page
  slots: { 'shell.actions': HelpButton, 'users.toolbar': ExportUsers }, // components in places of the core pages
})
```

| part | what it does |
|---|---|
| `nav` | menu groups between the core groups and the footer; a group with the label of an existing group (`Access`, `System`, another extension's) adds its items to it; an item with a `permission` is drawn only for who has it |
| `routes` | routes for a code-based route tree: `root.addChildren([...adminRoutes(root), ...adminExtensionRoutes(root)])`. An app with FILE-BASED routes (teamfind, realplan, mobile-parts) adds a route file under `src/routes/app/admin/` instead and wraps its page in `AdminPage` |
| `pages` | `login`, `users`, `roles`, `permissions`, `sessions`, `tasks`, `profile`: the page the core route draws (the route files render the exported `AdminUsers`, ...); the override gets the original as `Core`; the last registered override wins |
| `slots` | `shell.actions` (top bar), `shell.sidebar` (above "Back to the app"), `page.before` / `page.after` (around the content of every `AdminPage`, props `{ title }`), `users.toolbar` (buttons of the Users header); several extensions fill the same slot in registration order. `AdminSlots` (src/extend.tsx) is the list and the props; more slots are added there with one `<AdminSlot name="..." />` in the core page |

Own pages are built from the exported parts (`@lab/admin/ui/*`, `@lab/admin/pages/shared`: `TableCard`, `FormPage`, `ItemPage`, `useAct`, ...; `@lab/admin`: `AdminPage`, `adminApi`, `usePermissions`). The old `extendAdminNav([...])` still works (it is the `nav` part only).

## From JSR instead of the alias

`npx jsr add @lab/admin` (pnpm: `pnpm dlx jsr add @lab/admin`) puts the package into `node_modules/@lab/admin`; the imports are the same names (`@lab/admin`, `@lab/admin/ui/primitives`, `@lab/admin/server`, `@lab/admin/vite`), and the CSS comes as `installAdminStyles()` of `@lab/admin/styles` (JSR cannot carry a .css file). The app still provides react, `@tanstack/react-router`, `@tanstack/react-query`, zod (and hono for the in-page backend) and calls `configureAdmin` once. Nothing is published yet: `jsr.json` is ready (`cd packages/jsr/admin && npx jsr publish --dry-run --allow-dirty`); `npx jsr publish` needs the JSR scope `@lab` and the user's sign-in.

## Permissions: `module.model.action`

(Prototypes only for now: the Rust crates `packages/admin_api` / `admin_ui` / `auth` still gate everything with one `manage` permission and follow later.) Every service has the same scheme (`server/permissions.ts`): a permission is **`module.model.action`**, e.g. `auth.users.list`, `system.tasks.run`, `teamfind.moderation.edit`
(module = who owns it, model = the thing, action = what is done: `list`, `create`, `edit`, `remove`, `activate`, plus a model's own such as `run`, `cancel`). Names are
lowercase letters, digits and dashes; the API sends `module`, `model`, `action` and `built_in` next to the `name`.

- **Roles and users.** A user has many roles, a role has many permissions; a person's permissions are the union over his roles. The `admin` role is a superuser: it passes every check, also
  for permissions registered later (it cannot be renamed or deleted). Default roles: `admin`, `moderator` (`auth.users.list`, `auth.users.activate` and the grants of the services), `user` (none).
  The administrator makes custom roles with any permissions (Roles page: a tree module > model > action) and gives them to people (Users page).
- **Built-in and custom.** The permissions of the code are registered with `registerPermissions(module, { model: [actions] }, { role: [names] })` at start (core: `auth.users|roles|permissions|sessions`,
  `system.tasks`; teamfind: `teamfind.moderation.{list,edit}` in `server/db/admin-permissions.ts`, imported before the seed). They cannot be renamed or deleted; the administrator adds custom ones on the Permissions page.
  `ensureDefaultRoles(tables, nextId)` makes the missing rows (the roles only when there are none); a service that registers more later raises its store `VERSION` (or calls it at start).
- **Backend.** Every route has exactly one permission: `api.require('auth.users.edit', async (c, me) => ...)` (401 without a session, 403 `forbidden: <permission>`). The core routes are listed in `server/api.ts`; a service
  guards its own the same way. Activating an account (the `is_email_verified` box) needs `auth.users.activate`. A person who is not the `admin` can only change what he holds himself: he cannot give or take
  the `admin` role or a role with a permission he lacks, nor add or remove such a permission on a role.
- **Frontend.** `GET /admin/me` gives the roles and the effective permission names; `GET /admin/access` gives ALL roles (with their permission names) and ALL permissions for the pickers. `usePermissions()` (`src/api.ts`)
  gives `can('auth.users.edit')` and `canAny('auth.users')` (any action of a model, `canAny('auth')` any model of a module); `AdminPage` takes `permission` (the one that opens the page, else "No access"),
  menu items take `permission` (not drawn without it, an empty group neither), buttons are hidden without theirs. The interface only decides what to draw; the server is the one that refuses.
- **Who opens the admin.** The `admin` role, or any permission (`canManage`, also `user.canManage` of the apps): then each page and route needs its own. A person with no permission sees "No access".

## Add the service's own part

- **Menu:** `extendAdminNav([{ label, icon, items: [{ label, href, permission }] }])` (`nav.ts`), called once at the start (teamfind: `src/admin/teamfind.ts`). Labels are English keys, translated when drawn; `icon` is a name of `src/ui/icons.ts`.
- **Create and edit are pages, not dialogs** (the rule of `web-services/admin-design.md`): the list navigates to `<list>/new` and `<list>/<id>/edit` (`useGo`), the form is a `FormPage` (one card, Cancel and Save at the bottom), the route component is an `ItemPage` (the `AdminPage` gate with the breadcrumbs `Admin > List > New / Edit ...`, the permission of the action, the item loaded by the `id` of the address with a "Not found" alert); Save and Cancel go back with `useBackTo` (`pages/shared.tsx`; the core pages Users, Roles, Permissions and Tasks and teamfind's Professions and Skills are examples). Add the two routes next to `adminRoutes(root)` and a `GET` of one item to the API. A dialog is for confirmations only.
- **Page:** a component wrapped in `AdminPage` (gate + shell), made from `@lab/admin/ui/*` (`primitives`, `forms`, `table`, `overlays`, `toast`, `navigation`) and `@lab/admin/pages/shared` (`TableCard`, `ErrorBanner`, `useAct`), with `adminApi` / `humanError` of `@lab/admin/api`; routed in the app's router; give `AdminPage` the `permission` that opens it.
- **API:** add routes to `api.app` with `api.require<Env>('<module>.<model>.<action>', async (c, me) => ...)` (401 without a session, 403 without the permission; teamfind's moderation queue in `server/admin.ts`). Register the permissions first (see above).
- **System tasks:** `api.engine.registerHandler(name, { description, category, run })` (the `category` groups the task in the admin: Maintenance, Mail, Data, Deploy, Demo; default Other; `c.step(name, ms, smooth?)` moves the progress continuously unless `smooth` is false) and `registerAction(spec)` (teamfind: `email.send`, the seed reset actions).
- **Russian:** the texts of the service's own pages go into the app's own dictionary; `node tools/missing-ru.mjs` (here) checks only the core.

## Rules

- **One place.** A change of a core component, page, route or admin API is made here, once; every app gets it. Never copy a core file into an app.
- **`src/admin.css` is GENERATED** from `packages/ui_kit/styles/{tokens,reset,helpers,button,form,table,sidebar,shell,surface,navigation,overlay,toast}.css` plus `packages/admin_ui/src/admin.css`, every selector prefixed with `.adm` (`:root` becomes `.adm`, `.dark` becomes `.adm.dark`),
  so nothing leaks into the app; the script is not in the repo; regenerate by the same rule when `ui_kit` changes (a few blocks at the end are written by hand).
- No Cyrillic outside `src/ru.ts`; every text of the admin is an English `tr('...')` key with an entry in `src/ru.ts`.
- The in-page tests of the admin live with the app that has them (`teamfind/suite/admin.suite.js`).
