# @lab/cast

The twelve people of every service, for TypeScript: the prototypes (`web-services/<service>/frontend/server`), the dev panel ("Log in as") and the e2e tests.

- The list is [`packages/cargo/seed/cast.json`](../../cargo/seed/cast.json), the one source for Rust and TypeScript: slug, name and role as `[English, Russian]`. Everybody signs in as `<slug>@gmail.com` / `pass`.
- `avatarOf(slug)` is `/__cast/<slug>.jpg`. The dev server serves it (`castAvatars()` in `vite.config.ts`); **a build has no avatars** (`null`): the pictures are film stills, and some prototypes are public (`crm.anvilcode.ru/demo`).
- `PROTO_ADMIN` is the administrator of a prototype only. The real services have one administrator, `APP_ADMIN_LOGIN` of the env.

A new person: a line in `cast.json` and a square `packages/cargo/seed/avatars/<slug>.jpg`.
