//! The demo accounts of every dev environment (the same in every service, see dev/README.md): `user@mail.com` / `pass` and `admin@mail.com` / `admin`.
//! Ensured at every start in development ONLY (a new account, or the password put back); never on staging or production.
use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Initializer},
    environment::Environment,
    prelude::*,
};

use crate::models::users::{self, RegisterParams};

pub struct DemoUsersInitializer;

/// (email, password, name, roles on the account).
const DEMO: [(&str, &str, &str, &[&str]); 2] = [("user@mail.com", "pass", "Demo User", &["user"]), ("admin@mail.com", "admin", "Demo Admin", &["admin", "user"])];

#[async_trait]
impl Initializer for DemoUsersInitializer {
    fn name(&self) -> String {
        "demo-users".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        if ctx.environment != Environment::Development {
            return Ok(router);
        }
        if let Err(e) = ensure_all(ctx).await {
            tracing::error!(error = %e, "could not make the demo accounts");
        }
        Ok(router)
    }
}

/// The demo accounts and the demo CRM data (`seed::run`, which only fills the tables that are empty).
///
/// # Errors
/// When the database refuses.
pub async fn ensure_all(ctx: &AppContext) -> Result<()> {
    for (email, password, name, roles) in DEMO {
        if let Err(e) = ensure(ctx, email, password, name, roles).await {
            tracing::error!(error = %e, email, "could not make the demo account");
        }
    }
    crate::seed::run(ctx).await
}

async fn ensure(ctx: &AppContext, email: &str, password: &str, name: &str, roles: &[&str]) -> Result<()> {
    if let Ok(user) = users::Model::find_by_email(&ctx.db, email).await {
        if !user.verify_password(password) {
            user.clone().into_active_model().reset_password(&ctx.db, password).await?;
        }
        if user.role_names != serde_json::json!(roles) {
            let mut am = user.into_active_model();
            am.role_names = Set(serde_json::json!(roles));
            am.update(&ctx.db).await?;
        }
        return Ok(());
    }
    let params = RegisterParams { email: email.to_string(), password: password.to_string(), name: name.to_string() };
    let user = users::Model::create_with_password(&ctx.db, &params).await?;
    let mut am = user.into_active_model();
    am.role_names = Set(serde_json::json!(roles));
    am.verified(&ctx.db).await?;
    Ok(())
}
