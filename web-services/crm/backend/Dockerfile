# syntax=docker/dockerfile:1
#
# AnvilCRM backend (axum + sqlx, no loco) for staging and production: the release binary `anvilcrm` of the Cargo workspace web-services/crm
# (the core of backend/crates, the binary of backend/app and the modules of packages/*/server), with the default features (every module and lab-cast).
#
# The build context is the REPOSITORY ROOT (backend/app depends on packages/cargo/seed, the people of the cast, by a relative path):
#   docker build -f web-services/crm/backend/Dockerfile -t crm-backend:local .
#
# Settings (environment): DATABASE_URL (required), PORT (5150 in the lab's stacks), APP_URL or HOST (the public https address), DEPLOYMENT_ENV
# (local | stage | prod: the cast appears only on local and stage), APP_ADMIN_LOGIN / APP_ADMIN_PASSWORD (the administrator of the installation),
# RUST_LOG. The migrations of the core and of every module run at the start. The site and the cabinet are the other image (frontend/Dockerfile),
# which also passes /api here.
ARG RUST_TAG=1-bookworm
ARG RUNTIME_TAG=bookworm-slim

FROM rust:${RUST_TAG} AS build
WORKDIR /build
# the same relative paths as in the repository: ../../../../packages/cargo/seed from web-services/crm/backend/app
COPY packages/cargo/seed ./packages/cargo/seed
COPY web-services/crm ./web-services/crm
WORKDIR /build/web-services/crm
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/web-services/crm/target \
    cargo build --release --locked -p anvilcrm \
 && install -D target/release/anvilcrm /out/anvilcrm

FROM debian:${RUNTIME_TAG}
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin crm
WORKDIR /app
COPY --from=build /out/anvilcrm /app/anvilcrm
USER crm
ENV PORT=5150 RUST_LOG=info
EXPOSE 5150
ENTRYPOINT ["/app/anvilcrm"]
CMD ["serve"]
