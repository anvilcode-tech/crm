//! Starts the worker of the automation (`services/engine.rs`) with the server. The tests call its rounds themselves.
use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Initializer},
    environment::Environment,
    Result,
};

pub struct AutomationInitializer;

#[async_trait]
impl Initializer for AutomationInitializer {
    fn name(&self) -> String {
        "automation".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        if ctx.environment != Environment::Test {
            crate::services::engine::start(ctx);
        }
        Ok(router)
    }
}
