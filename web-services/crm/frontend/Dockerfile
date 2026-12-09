# syntax=docker/dockerfile:1
#
# AnvilCRM frontend for staging and production: the vite build of the pnpm workspace web-services/crm (frontend/sdk, frontend/app, packages/*/web),
# served by nginx. The site owns every address of its host: the landing (/), the docs (/docs), the cabinet (/app) and the admin (/app/admin); nginx
# passes /api to the backend container (API_UPSTREAM, `crm-backend:5150` in the lab's stacks), so traefik sends the whole host here.
#
# The build context is the REPOSITORY ROOT (the admin of the installation is the shared @lab/admin of packages/jsr/admin, with toast and cast):
#   docker build -f web-services/crm/frontend/Dockerfile -t crm-frontend:local .
ARG NODE_TAG=24-alpine
ARG NGINX_TAG=1-alpine

FROM node:${NODE_TAG} AS build
RUN corepack enable
WORKDIR /repo
# what vite.config.ts and @lab/admin import from outside the workspace (../../../../packages from frontend/app)
COPY packages/jsr/admin ./packages/jsr/admin
COPY packages/jsr/toast ./packages/jsr/toast
COPY packages/jsr/cast ./packages/jsr/cast
COPY packages/cargo/seed/cast.json ./packages/cargo/seed/cast.json
# the manifests first, so the install layer is cached
COPY web-services/crm/package.json web-services/crm/pnpm-lock.yaml web-services/crm/pnpm-workspace.yaml ./web-services/crm/
COPY web-services/crm/frontend/sdk/package.json ./web-services/crm/frontend/sdk/
COPY web-services/crm/frontend/app/package.json ./web-services/crm/frontend/app/
COPY web-services/crm/packages ./web-services/crm/packages
WORKDIR /repo/web-services/crm
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY web-services/crm/frontend ./frontend
RUN cd frontend/app && pnpm exec vite build

FROM nginx:${NGINX_TAG}
COPY web-services/crm/frontend/nginx.conf /etc/nginx/templates/default.conf.template
ENV API_UPSTREAM=crm-backend:5150
COPY --from=build /repo/web-services/crm/frontend/app/dist /usr/share/nginx/html
EXPOSE 80
