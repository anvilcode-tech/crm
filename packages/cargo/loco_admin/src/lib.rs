//! The shared admin back-office API for loco apps: `/api/admin` (login, me, logout, users, roles, permissions, sessions, system tasks), the contract of the
//! React admin (`packages/jsr/admin`) and of its Hono prototype. See README.md for the three steps that add it to a service.
//!
//! * [`routes`] the routes, for `Hooks::routes`
//! * [`AdminInitializer`] boot work: the registered permissions are written to the database, the scheduler of the system tasks starts
//! * [`ensure_env_admin`] the administrator of the deployment from `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`, called by a service from its own initializer (the services whose first
//!   account needs more than a row in `users` have their own, e.g. a workspace)
//! * [`AdminMigration`] the tables and the default data, for the `Migrator` of the service
//! * [`Admin`] the extractor of service routes (`admin.require("module.model.action")?`), [`register_permissions`] for the permissions of a service,
//!   [`tasks::register_handler`] for its system tasks
pub mod auth;
pub mod catalog;
pub mod cron;
pub mod demo;
pub mod error;
pub mod hooks;
pub mod mail;
pub mod migration;
pub mod routes;
pub mod store;
pub mod tasks;

pub use auth::{open_session, Admin};
pub use catalog::{register_permissions, CRUD};
pub use error::{ApiError, ApiResult};
pub use hooks::on_user_created;
pub use mail::mail_from;
pub use migration::AdminMigration;
pub use routes::routes;
pub use tasks::{register_action, register_handler, ActionSpec, HandlerDef, HandlerError, HandlerResult, RunCtx};

use loco_rs::{
    app::{AppContext, Initializer},
    Result,
};

/// Boot work of the admin: writes the registered permissions to the database (new ones go to `admin` and to the default roles that carry them) and starts the
/// scheduler of the system tasks. Add it to `Hooks::initializers`.
#[derive(Default)]
pub struct AdminInitializer;

#[async_trait::async_trait]
impl Initializer for AdminInitializer {
    fn name(&self) -> String {
        "loco-admin".to_string()
    }

    async fn before_run(&self, ctx: &AppContext) -> Result<()> {
        store::ensure_permissions(&ctx.db, &catalog::builtin_permissions(), &catalog::default_grants()).await.map_err(|e| loco_rs::Error::Message(format!("admin: could not write the permissions: {e}")))?;
        tasks::start_scheduler(ctx.clone());
        Ok(())
    }
}

/// The administrator of a deployment, from the environment of every service: `APP_ADMIN_LOGIN` (the e-mail address that signs in) and `APP_ADMIN_PASSWORD`.
/// Both set and not empty: at every start the account is created (verified, roles `admin` and `user`) or, when it exists, made an administrator again, verified,
/// and its password put back when it differs. Either one missing: nothing happens. Never logs the password; a failure is logged and does not stop the service.
pub async fn ensure_env_admin(ctx: &AppContext) {
    let var = |n: &str| std::env::var(n).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let (Some(login), Some(password)) = (var("APP_ADMIN_LOGIN"), var("APP_ADMIN_PASSWORD")) else { return };
    match ensure_admin(ctx, &login, &password).await {
        Ok(created) => tracing::info!(login = %login, created, "the administrator from APP_ADMIN_LOGIN is in place"),
        Err(e) => tracing::error!(login = %login, error = %e, "could not make the administrator from APP_ADMIN_LOGIN"),
    }
}

async fn ensure_admin(ctx: &AppContext, login: &str, password: &str) -> std::result::Result<bool, String> {
    use loco_rs::hash;
    if let Some(user) = store::user_by_email(&ctx.db, login).await.map_err(|e| e.to_string())? {
        let mut roles = user.roles();
        let mut patch = store::UserPatch::default();
        if !roles.iter().any(|r| r == "admin") {
            roles.push("admin".to_string());
            patch.roles = Some(roles);
        }
        if user.email_verified_at.is_none() {
            patch.verified = Some(true);
        }
        if !hash::verify_password(password, &user.password) {
            patch.password_hash = Some(hash::hash_password(password).map_err(|e| e.to_string())?);
        }
        store::patch_user(&ctx.db, user.pid, patch).await.map_err(|e| e.to_string())?;
        return Ok(false);
    }
    let hashed = hash::hash_password(password).map_err(|e| e.to_string())?;
    let name = login.split('@').next().unwrap_or(login).to_string();
    let user = store::insert_user(&ctx.db, store::NewUser { email: login, name: &name, password_hash: &hashed, verified: true, roles: vec!["admin".to_string(), "user".to_string()] })
        .await
        .map_err(|e| e.to_string())?;
    hooks::user_created(ctx, &user).await;
    Ok(true)
}
