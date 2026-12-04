//! The users of a service outside production, the same in every service (web-services/CLAUDE.md, the RULE): the fixed twelve people of the shared `seed` crate (`<slug>@gmail.com` / `pass`)
//! and the administrator of `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`. There are no other ready-made accounts. Production has only that administrator.
//!
//! - [`CastInitializer`] (or [`ensure_cast`], for a service that also makes data for the people): the start of the local stack, so a fresh database has the people at once; nothing is deleted.
//! - [`register_seed_tasks`]: the two tasks of the Tasks page ("Seed: English data" / "Seed: Russian data"). A run wipes the tables of the service, deletes every user but the administrator,
//!   creates the people and loads the data of the service. [`reload`] is the same for `cargo loco db seed`.
//! - [`reload_users`] is the users part alone, for a service with a reload of its own (stockone).
//!
//! The tasks run only where `DEPLOYMENT_ENV` is `local` or `stage`. Production lists them disabled, and the code refuses there too.
use std::future::Future;

use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Initializer},
    hash,
};
use sea_orm::{ConnectionTrait, DbBackend, Statement, TransactionTrait, Value};
use serde_json::json;

use crate::tasks::{register_action, register_handler, ActionSpec, HandlerDef, HandlerResult, RunCtx};

/// The people themselves (`CAST`, `email_of`, `PASSWORD`), for a service that does not depend on the crate.
pub use ::seed as cast;

/// The deployments where a seed reload may run (`DEPLOYMENT_ENV`).
pub const SEED_DEPLOYMENTS: [&str; 2] = ["local", "stage"];
const STEP_MS: u64 = 800;

/// Whether this deployment allows a seed reload.
#[must_use]
pub fn seed_allowed() -> bool {
    SEED_DEPLOYMENTS.contains(&std::env::var("DEPLOYMENT_ENV").unwrap_or_default().as_str())
}

/// The address of `APP_ADMIN_LOGIN`, when it is set.
#[must_use]
pub fn env_admin_login() -> Option<String> {
    std::env::var("APP_ADMIN_LOGIN").ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// Whether `SEED_LANG` asks for the Russian names and texts (`cargo loco db seed`, the start of the local stack); English is the default.
#[must_use]
pub fn seed_russian() -> bool {
    std::env::var("SEED_LANG").is_ok_and(|l| l.trim().eq_ignore_ascii_case("ru"))
}

async fn insert_cast<C: ConnectionTrait>(db: &C, russian: bool) -> Result<u64, String> {
    let has_avatar = db
        .query_one_raw(Statement::from_string(DbBackend::Postgres, "SELECT 1 AS x FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'avatar'"))
        .await
        .map_err(|e| e.to_string())?
        .is_some();
    let password = hash::hash_password(::seed::PASSWORD).map_err(|e| e.to_string())?; // one argon2 hash for all: it is slow
    let side = usize::from(russian);
    let sql = if has_avatar {
        "INSERT INTO users (pid, email, password, api_key, name, email_verified_at, role_names, avatar) \
         VALUES (gen_random_uuid(), $1, $2, 'lo-' || gen_random_uuid()::text, $3, now(), '[\"user\"]'::jsonb, $4) ON CONFLICT (email) DO NOTHING"
    } else {
        "INSERT INTO users (pid, email, password, api_key, name, email_verified_at, role_names) \
         VALUES (gen_random_uuid(), $1, $2, 'lo-' || gen_random_uuid()::text, $3, now(), '[\"user\"]'::jsonb) ON CONFLICT (email) DO NOTHING"
    };
    let mut made = 0;
    for p in ::seed::CAST {
        let mut vals: Vec<Value> = vec![::seed::email_of(p.slug).into(), password.clone().into(), p.name[side].into()];
        if has_avatar {
            vals.push(::seed::avatar_data_url(p.slug).into());
        }
        made += db.execute_raw(Statement::from_sql_and_values(DbBackend::Postgres, sql, vals)).await.map_err(|e| e.to_string())?.rows_affected();
    }
    Ok(made)
}

/// Creates the people of the cast that are missing (local and staging only; elsewhere nothing happens). Returns how many were made.
///
/// # Errors
/// When the database cannot be written.
pub async fn ensure_cast(ctx: &AppContext, russian: bool) -> Result<u64, String> {
    if !seed_allowed() {
        return Ok(0);
    }
    let list = ::seed::CAST.iter().map(|p| format!("'{}'", ::seed::email_of(p.slug))).collect::<Vec<_>>().join(", ");
    let row = ctx.db.query_one_raw(Statement::from_string(DbBackend::Postgres, format!("SELECT count(*) AS n FROM users WHERE email IN ({list})"))).await.map_err(|e| e.to_string())?;
    let there: i64 = row.and_then(|r| r.try_get("", "n").ok()).unwrap_or(0);
    if usize::try_from(there).unwrap_or(0) == ::seed::CAST.len() {
        return Ok(0);
    }
    insert_cast(&ctx.db, russian).await
}

/// The people of the cast at the start of the local stack (`DEPLOYMENT_ENV=local`), when they are missing. Staging gets them from the seed tasks, production never.
pub struct CastInitializer;

#[async_trait]
impl Initializer for CastInitializer {
    fn name(&self) -> String {
        "cast".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> loco_rs::Result<AxumRouter> {
        if is_local() {
            match ensure_cast(ctx, seed_russian()).await {
                Ok(0) => {}
                Ok(n) => tracing::info!(people = n, "the people of the cast are in place"),
                Err(e) => tracing::error!(error = %e, "could not make the people of the cast"),
            }
        }
        Ok(router)
    }
}

/// The local stack (`DEPLOYMENT_ENV=local`).
#[must_use]
pub fn is_local() -> bool {
    std::env::var("DEPLOYMENT_ENV").as_deref() == Ok("local")
}

/// Deletes every user except `APP_ADMIN_LOGIN` and the addresses of `keep` (their `pid` and admin sessions stay, so whoever started the task stays signed
/// in), creates the cast (`<slug>@gmail.com` / `pass`, the name in the language of the task, the avatar when the table has an `avatar` column) and
/// puts the administrator of `APP_ADMIN_LOGIN` in place. Returns the number of people.
///
/// # Errors
/// When this deployment may not be seeded or the database cannot be written.
pub async fn reload_users(ctx: &AppContext, russian: bool, keep: &[String]) -> Result<usize, String> {
    wipe_and_people(ctx, russian, keep, "").await
}

async fn wipe_and_people(ctx: &AppContext, russian: bool, keep: &[String], wipe: &str) -> Result<usize, String> {
    if !seed_allowed() {
        return Err("Not available in this deployment (only local and stage)".to_string());
    }
    let mut kept: Vec<String> = env_admin_login().into_iter().collect();
    kept.extend(keep.iter().cloned());
    let list = kept.iter().map(|e| format!("'{}'", e.to_lowercase().replace('\'', "''"))).collect::<Vec<_>>().join(", ");
    let not_kept = if list.is_empty() { "TRUE".to_string() } else { format!("lower(email) NOT IN ({list})") };
    let tx = ctx.db.begin().await.map_err(|e| e.to_string())?;
    if !wipe.is_empty() {
        tx.execute_unprepared(wipe).await.map_err(|e| e.to_string())?;
    }
    tx.execute_unprepared(&format!("DELETE FROM users WHERE {not_kept}")).await.map_err(|e| e.to_string())?;
    insert_cast(&tx, russian).await?;
    tx.commit().await.map_err(|e| e.to_string())?;
    crate::ensure_env_admin(ctx).await;
    Ok(::seed::CAST.len())
}

/// The whole reload without the Tasks page (`cargo loco db seed`): `wipe` (SQL that empties the tables of the service), the people and the administrator, then `load` (the data of the
/// service; the flag: in Russian).
///
/// # Errors
/// When this deployment may not be seeded or the database cannot be written.
pub async fn reload<F, Fut>(ctx: &AppContext, russian: bool, wipe: &str, load: F) -> Result<(), String>
where
    F: FnOnce(AppContext, bool) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    wipe_and_people(ctx, russian, &[], wipe).await?;
    load(ctx.clone(), russian).await
}

/// Registers `seed.reset-en` and `seed.reset-ru`. `site` is the name the cards show ("AnvilCode"). `wipe` is the SQL that empties the tables of the service before the users are deleted
/// (`TRUNCATE parts, orders RESTART IDENTITY CASCADE`; empty when there is nothing). `load` runs after the people are there and makes the data of the service (the flag: in Russian).
pub fn register_seed_tasks<F, Fut>(site: &str, wipe: &'static str, load: F)
where
    F: Fn(AppContext, bool) -> Fut + Clone + Send + Sync + 'static,
    Fut: Future<Output = Result<(), String>> + Send + 'static,
{
    for (name, russian) in [("seed.reset-en", false), ("seed.reset-ru", true)] {
        let language = if russian { "Russian" } else { "English" };
        let load = load.clone();
        let def = HandlerDef::new(&format!("Wipe {site} and load the {language} demo data"), move |run| run_reload(run, russian, wipe, load.clone()))
            .category("Data")
            .only_in(&SEED_DEPLOYMENTS);
        register_handler(name, def);
        register_action(ActionSpec {
            name: name.into(),
            title: format!("Seed: {language} data"),
            category: Some("Data".into()),
            // the same texts in every service: the frontends translate them by the whole text
            description: format!(
                "Deletes ALL data of the site (every user, administrators included) and loads the demo data: the {} people of every service (<slug>@gmail.com / pass) and the administrator of APP_ADMIN_LOGIN (you stay signed in). Local and staging only.",
                ::seed::CAST.len()
            ),
            confirm: "Delete ALL data of the site and load the demo data? This cannot be undone.".into(),
            dangerous: true,
            payload: json!({}),
        });
    }
}

async fn run_reload<F, Fut>(run: RunCtx, russian: bool, wipe: &'static str, load: F) -> HandlerResult
where
    F: Fn(AppContext, bool) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    if !seed_allowed() {
        return Err("Not available in this deployment (only local and stage)".to_string().into());
    }
    run.total(3);
    run.step("Keeping the administrator", STEP_MS).await?;
    let n = wipe_and_people(&run.ctx, russian, &[], wipe).await?;
    run.step(&format!("Deleted all data, created the {n} people and the administrator"), STEP_MS).await?;
    load(run.ctx.clone(), russian).await?;
    run.step(&format!("Loaded the {} demo data", if russian { "Russian" } else { "English" }), STEP_MS).await?;
    Ok(())
}
