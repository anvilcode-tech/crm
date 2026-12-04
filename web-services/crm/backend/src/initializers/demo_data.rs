//! The start of the local stack (`DEPLOYMENT_ENV=local`): the people of the cast when they are missing and the demo data (`crate::seed`) when there is none. Staging gets them from the
//! seed tasks of the admin, production never. The tests run with `DEPLOYMENT_ENV=local` too, but start empty.
use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_admin::demo;
use loco_rs::{
    app::{AppContext, Initializer},
    environment::Environment,
    Result,
};

pub struct DemoDataInitializer;

#[async_trait]
impl Initializer for DemoDataInitializer {
    fn name(&self) -> String {
        "demo-data".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        if demo::is_local() && ctx.environment != Environment::Test {
            if let Err(e) = ensure_all(ctx).await {
                tracing::error!(error = %e, "could not make the demo data");
            }
        }
        Ok(router)
    }
}

/// The people and their data; what is there already stays as it is.
async fn ensure_all(ctx: &AppContext) -> std::result::Result<(), String> {
    let russian = demo::seed_russian();
    demo::ensure_cast(ctx, russian).await?;
    if crate::seed::is_loaded(&ctx.db).await.map_err(|e| e.to_string())? {
        return Ok(());
    }
    crate::seed::load(ctx.clone(), russian).await
}
