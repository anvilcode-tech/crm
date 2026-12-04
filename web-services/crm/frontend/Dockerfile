# syntax=docker/dockerfile:1
#
# crm frontend (React, the cabinet under /app) for production and staging: mode 3 of the frontend, `vite build` WITHOUT the in-page backend (server/, mocks/, MSW),
# the dev tools, the debug panel and the review comments, minified. The app talks to the loco backend through traefik: /api (and /ws) on the same host.
#
# The build context is the REPOSITORY ROOT (the app imports the shared UI and admin of prototypes/ by relative paths, see vite.config.ts):
#   docker build -f web-services/crm/frontend/Dockerfile -t crm-frontend:local .
#
# The image serves the files with nginx: an address under /app answers index.html (the router of the app takes over), /assets are fingerprinted and cached for a year.
# traefik sends Host(crm) && PathPrefix(/app, /assets, /demo, /favicon.svg) here and everything else (/api, /static, the landing) to the backend image.
ARG NODE_TAG=24-alpine
ARG NGINX_TAG=1-alpine

FROM node:${NODE_TAG} AS build
RUN corepack enable
WORKDIR /repo
# what vite.config.ts imports from outside the app (relative: ../../../prototypes/...); the lock file first so the install layer is cached
COPY prototypes/ui ./prototypes/ui
COPY packages/jsr/admin ./packages/jsr/admin
# the shared toasts (@lab/toast resolves to packages/jsr/toast; the admin uses it too)
COPY packages/jsr/toast ./packages/jsr/toast
# the people of the cast (@lab/cast, names and e-mails only: the context has no avatars); the demo build keeps its neutral "Demo User" (server/db/people.ts)
COPY packages/jsr/cast ./packages/jsr/cast
COPY packages/cargo/seed/cast.json ./packages/cargo/seed/cast.json
COPY prototypes/ai-comments-plugin.js prototypes/ui-suite-plugin.js ./prototypes/
COPY web-services/crm/frontend/package.json web-services/crm/frontend/pnpm-lock.yaml web-services/crm/frontend/pnpm-workspace.yaml ./web-services/crm/frontend/
WORKDIR /repo/web-services/crm/frontend
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY web-services/crm/frontend ./
# a production build: no VITE_PROTO_BUILD (the in-page backend is dropped), no `vite serve` plugins (debug panel, ai-comments, in-page tests)
RUN pnpm exec vite build && rm -f dist/mockServiceWorker.js
# the public demo (crm.anvilcode.ru/demo): the same app with the in-page backend (Hono behind the MSW service worker, the prototype's demo data), signed in as the demo user,
# under /demo; built after the guard of the real bundle below looks only at dist, into its own folder (dist-demo), so the real /app never carries the prototype
RUN VITE_PROTO_BUILD=1 VITE_DEMO=1 pnpm exec vite build
# a guard: nothing of the prototype or the dev tools may be in the bundle (the markers are texts only that code has)
RUN if grep -rIl -e "__labDebugHost" -e "__labQueryClient" -e "Hono" -e "mockServiceWorker" -e "Open the dev panel" dist; then echo "the production bundle holds prototype or dev code" >&2; exit 1; fi

FROM nginx:${NGINX_TAG}
COPY web-services/crm/frontend/nginx.conf /etc/nginx/templates/default.conf.template
# the site's default language (en | ru), put into the page by nginx.conf; production sets ru
ENV DEFAULT_LANG=en
COPY --from=build /repo/web-services/crm/frontend/dist /usr/share/nginx/html
COPY --from=build /repo/web-services/crm/frontend/dist-demo /usr/share/nginx/html/demo
EXPOSE 80
