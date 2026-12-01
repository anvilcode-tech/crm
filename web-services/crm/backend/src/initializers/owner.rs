//! The administrator of a deployed backend (`APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`, the same two variables in every service): made at start from the two variables, in every environment, so a
//! public address always has someone who can open `/app/admin`. A missing account is created confirmed, with the roles `admin` and `user`; an
//! account that exists gets the `admin` role and its password put back when it differs. Nothing happens when the variables are not set (development uses the demo accounts instead).
use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Initializer},
    prelude::*,
};
use serde_json::json;

use crate::models::users::{self, RegisterParams};

pub struct OwnerInitializer;

#[async_trait]
impl Initializer for OwnerInitializer {
    fn name(&self) -> String {
        "owner".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        let var = |name: &str| std::env::var(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        if let (Some(email), Some(password)) = (var("APP_ADMIN_LOGIN"), var("APP_ADMIN_PASSWORD")) {
            match ensure_owner(ctx, &email, &password).await {
                Ok(()) => tracing::info!(email, "the administrator account is in place (APP_ADMIN_LOGIN)"),
                Err(e) => tracing::error!(error = %e, "could not make the administrator account"),
            }
        }
        Ok(router)
    }
}

/// The account `email` exists, is confirmed, has the `admin` role and the password `password`.
///
/// # Errors
/// When the database refuses.
pub async fn ensure_owner(ctx: &AppContext, email: &str, password: &str) -> Result<()> {
    let email = email.trim().to_lowercase();
    let user = match users::Model::find_by_email(&ctx.db, &email).await {
        Ok(u) => u,
        Err(_) => {
            let params = RegisterParams { email: email.clone(), password: password.to_string(), name: "Administrator".to_string() };
            users::Model::create_with_password(&ctx.db, &params).await?
        }
    };
    // a password that differs from APP_ADMIN_PASSWORD is put back, as loco_admin::ensure_env_admin does in teamfind and mobile-parts (the sessions of the old password end)
    let user = if user.verify_password(password) { user } else { user.into_active_model().reset_password(&ctx.db, password).await? };
    let mut roles: Vec<String> = user.role_names.as_array().map(|r| r.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    for want in ["admin", "user"] {
        if !roles.iter().any(|r| r == want) {
            roles.push(want.to_string());
        }
    }
    let confirmed = user.email_verified_at.is_some();
    let mut am = user.into_active_model();
    am.role_names = Set(json!(roles));
    let updated = am.update(&ctx.db).await?;
    if !confirmed {
        updated.into_active_model().verified(&ctx.db).await?;
    }
    Ok(())
}
