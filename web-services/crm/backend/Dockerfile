# syntax=docker/dockerfile:1
#
# crm backend (loco + Postgres) for production and staging: the release binary, the config, the Tera views, the Fluent texts and the static files of the public pages.
#
# The build context is the REPOSITORY ROOT (the backend depends on the shared crates in packages/cargo by a relative path):
#   docker build -f web-services/crm/backend/Dockerfile -t crm-backend:local .
#
# Run it with LOCO_ENV=production and the settings of config/production.yaml: DATABASE_URL, REDIS_URL, JWT_SECRET (a long random string, 32+ characters: a shorter one stops the start with a clear message), HOST (the public https address: the links of the mails and the
# canonical links of the pages), MAILER_HOST / MAILER_PORT / MAILER_USER / MAILER_PASSWORD. The tables are migrated at the start (DB_AUTO_MIGRATE, default true).
# Optional: LOGIN_RATE_EMAIL / LOGIN_RATE_IP / LOGIN_RATE_WINDOW / LOGIN_RATE_SIGNUP_IP / LOGIN_RATE_SIGNUP_WINDOW (sign in and sign up limits, on in production by default), FORGOT_LIMIT_EMAIL / FORGOT_LIMIT_IP, LOCALES, SIGNUP (`invited`: only an invited address may sign up), APP_ADMIN_LOGIN / APP_ADMIN_PASSWORD (the administrator account), TG_BOT_API_KEY / TG_BOT_ID (the Telegram message of a demo request).
# The React app (the cabinet at /app) is the other image, web-services/crm/frontend/Dockerfile; traefik sends /api, /static and the public pages here and /app there.
ARG RUST_TAG=1-bookworm
ARG RUNTIME_TAG=bookworm-slim

FROM rust:${RUST_TAG} AS build
WORKDIR /build
# the same relative path as in the repository: ../../../packages/cargo/loco_admin from the backend folder
COPY packages/cargo ./packages/cargo
COPY web-services/crm/backend ./web-services/crm/backend
WORKDIR /build/web-services/crm/backend
# the cache mounts keep the crates and the compiled dependencies between builds; the binary is copied out of the cached target folder
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/web-services/crm/backend/target \
    cargo build --release --locked --bin crm-cli \
 && install -D target/release/crm-cli /out/crm-cli

FROM debian:${RUNTIME_TAG}
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin crm
WORKDIR /app
COPY --from=build /out/crm-cli /app/crm-cli
# read at run time, relative to the working directory: config/<LOCO_ENV>.yaml, assets/views (Tera), assets/i18n (Fluent), assets/static (served at /static)
COPY web-services/crm/backend/config ./config
COPY web-services/crm/backend/assets ./assets
USER crm
ENV LOCO_ENV=production BINDING=0.0.0.0 PORT=5150
EXPOSE 5150
# the server and the worker of the background queue in one process
ENTRYPOINT ["/app/crm-cli"]
CMD ["start", "--server-and-worker"]
