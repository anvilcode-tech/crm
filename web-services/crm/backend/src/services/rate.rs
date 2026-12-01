//! Rate limits counted in the database (`rate_events`, so they hold across instances).
//! * Forgot password (always on): 3 per address and 10 per client address per hour, counted for unknown addresses too (no one can tell who is registered).
//!   `FORGOT_LIMIT_EMAIL` and `FORGOT_LIMIT_IP` change the numbers, `0` switches one off.
//! * Sign in: failed attempts per address (also for an address nobody has: no enumeration) and per client address in a window; a good sign in forgets the failures of the address.
//! * Sign up: attempts per client address in a window.
//!   ON in production (5 failures per address and 30 per client address per 15 minutes; 10 sign ups per client address per hour), OFF in development and test, so the e2e runs of one
//!   address are not blocked. `LOGIN_RATE_EMAIL`, `LOGIN_RATE_IP`, `LOGIN_RATE_WINDOW` (seconds), `LOGIN_RATE_SIGNUP_IP`, `LOGIN_RATE_SIGNUP_WINDOW` (seconds) override them in any
//!   environment; `0` as a number switches that limit off.
use axum::http::{header, HeaderMap, StatusCode};
use loco_rs::{app::AppContext, environment::Environment};
use sea_orm::{ConnectionTrait, DatabaseConnection, Statement};

use crate::api::{ApiError, ApiResult};

pub const FORGOT_EMAIL: &str = "forgot_email";
pub const FORGOT_IP: &str = "forgot_ip";
pub const HOUR: i64 = 3600;

/// The limit of `kind` from the environment (`FORGOT_LIMIT_EMAIL`, `FORGOT_LIMIT_IP`) or its default.
#[must_use]
pub fn limit(kind: &str) -> i64 {
    let (var, default) = if kind == FORGOT_EMAIL { ("FORGOT_LIMIT_EMAIL", 3) } else { ("FORGOT_LIMIT_IP", 10) };
    std::env::var(var).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(default)
}

/// The client address behind traefik: the first of `X-Forwarded-For`, else `X-Real-IP`; empty when there is none (an empty key is not limited).
#[must_use]
pub fn client_ip(headers: &HeaderMap) -> String {
    let get = |name: header::HeaderName| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let forwarded = get(header::HeaderName::from_static("x-forwarded-for"));
    let first = forwarded.split(',').next().unwrap_or("").trim().to_string();
    if first.is_empty() { get(header::HeaderName::from_static("x-real-ip")).trim().to_string() } else { first }
}

fn stmt(db: &DatabaseConnection, sql: &str, values: Vec<sea_orm::Value>) -> Statement {
    Statement::from_sql_and_values(db.get_database_backend(), sql, values)
}

/// Counts one event of `kind` for `key` and refuses (429, "too many attempts") when the window already holds `max` of them. A key that is empty or a `max` of 0 is not limited.
pub async fn hit(db: &DatabaseConnection, kind: &str, key: &str, max: i64, window_secs: i64) -> ApiResult<()> {
    if key.is_empty() || max <= 0 {
        return Ok(());
    }
    let row = db
        .query_one_raw(stmt(
            db,
            "SELECT count(*) AS n, extract(epoch FROM (min(at) + make_interval(secs => $3::double precision) - now()))::bigint AS retry FROM rate_events WHERE kind = $1 AND key = $2 AND at > now() - make_interval(secs => $3::double precision)",
            vec![kind.into(), key.into(), (window_secs as f64).into()],
        ))
        .await?;
    let (n, retry) = match row {
        Some(r) => (r.try_get::<i64>("", "n")?, r.try_get::<Option<i64>>("", "retry")?.unwrap_or(1)),
        None => (0, 1),
    };
    if n >= max {
        let mut e = ApiError::new(StatusCode::TOO_MANY_REQUESTS, "too many attempts");
        e.retry_after = Some(retry.max(1));
        return Err(e);
    }
    db.execute_raw(stmt(db, "INSERT INTO rate_events (kind, key) VALUES ($1, $2)", vec![kind.into(), key.into()])).await?;
    Ok(())
}

pub const LOGIN_EMAIL: &str = "login_email";
pub const LOGIN_IP: &str = "login_ip";
pub const SIGNUP_IP: &str = "signup_ip";

/// A number of the `LOGIN_RATE_*` family: the variable when it is set, else `production_default` in production and 0 (off) elsewhere.
fn env_number(ctx: &AppContext, var: &str, production_default: i64) -> i64 {
    std::env::var(var).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(if ctx.environment == Environment::Production { production_default } else { 0 })
}

/// (max, window in seconds) of a sign in / sign up limit (`LOGIN_EMAIL`, `LOGIN_IP`, `SIGNUP_IP`).
#[must_use]
pub fn sign_in_limit(ctx: &AppContext, kind: &str) -> (i64, i64) {
    let window = |var: &str, default: i64| std::env::var(var).ok().and_then(|v| v.trim().parse().ok()).filter(|w| *w > 0).unwrap_or(default);
    match kind {
        LOGIN_EMAIL => (env_number(ctx, "LOGIN_RATE_EMAIL", 5), window("LOGIN_RATE_WINDOW", 900)),
        LOGIN_IP => (env_number(ctx, "LOGIN_RATE_IP", 30), window("LOGIN_RATE_WINDOW", 900)),
        _ => (env_number(ctx, "LOGIN_RATE_SIGNUP_IP", 10), window("LOGIN_RATE_SIGNUP_WINDOW", 3600)),
    }
}

/// Refuses (429, "too many attempts", `Retry-After`) when the window already holds `max` events of `kind` for `key`; counts nothing.
pub async fn check(db: &DatabaseConnection, kind: &str, key: &str, max: i64, window_secs: i64) -> ApiResult<()> {
    if key.is_empty() || max <= 0 {
        return Ok(());
    }
    let row = db
        .query_one_raw(stmt(
            db,
            "SELECT count(*) AS n, extract(epoch FROM (min(at) + make_interval(secs => $3::double precision) - now()))::bigint AS retry FROM rate_events WHERE kind = $1 AND key = $2 AND at > now() - make_interval(secs => $3::double precision)",
            vec![kind.into(), key.into(), (window_secs as f64).into()],
        ))
        .await?;
    let (n, retry) = match row {
        Some(r) => (r.try_get::<i64>("", "n")?, r.try_get::<Option<i64>>("", "retry")?.unwrap_or(1)),
        None => (0, 1),
    };
    if n >= max {
        let mut e = ApiError::new(StatusCode::TOO_MANY_REQUESTS, "too many attempts");
        e.retry_after = Some(retry.max(1));
        return Err(e);
    }
    Ok(())
}

/// Counts one event.
pub async fn record(db: &DatabaseConnection, kind: &str, key: &str) -> ApiResult<()> {
    if key.is_empty() {
        return Ok(());
    }
    db.execute_raw(stmt(db, "INSERT INTO rate_events (kind, key) VALUES ($1, $2)", vec![kind.into(), key.into()])).await?;
    Ok(())
}

/// Forgets the events of `kind` for `key` (a good sign in clears the failures of the address).
pub async fn clear(db: &DatabaseConnection, kind: &str, key: &str) -> ApiResult<()> {
    db.execute_raw(stmt(db, "DELETE FROM rate_events WHERE kind = $1 AND key = $2", vec![kind.into(), key.into()])).await?;
    Ok(())
}
