//! The glue for loco backends (feature `loco`).
//!
//! ```ignore
//! // app.rs
//! impl Hooks for App {
//!     fn init_logger(_ctx: &AppContext) -> Result<bool> { observability::loco::init_logger::<Self>() }
//!     async fn initializers(_ctx: &AppContext) -> Result<Vec<Box<dyn Initializer>>> {
//!         Ok(vec![Box::new(observability::loco::ObservabilityInitializer)])
//!     }
//! }
//! ```
//!
//! `init_logger` installs the subscriber of [`crate::init`] (stdout, JSON when `LOG_FORMAT=json`, the trace id in every line, panics as one event, OTLP
//! traces and metrics when the `OTEL_EXPORTER_OTLP_*` variables are set) instead of the logger of loco, and keeps the guard for the life of the process.
//! The initializer wraps the router: every request gets a span (the parent is the `traceparent` of traefik) and is counted and timed
//! (`http.server.request.count`, `http.server.request.duration`, by method, route and status).
use std::sync::OnceLock;

use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Hooks, Initializer},
    Result,
};

static GUARD: OnceLock<crate::Guard> = OnceLock::new();

/// The `Hooks::init_logger` of the app. Returns `true`: loco does not set up its own logger.
///
/// # Errors
/// Never; the signature is the one of the hook.
pub fn init_logger<H: Hooks>() -> Result<bool> {
    let _ = GUARD.set(crate::init(H::app_name()));
    Ok(true)
}

/// Adds the request span and the RED metrics to the router.
pub struct ObservabilityInitializer;

#[async_trait]
impl Initializer for ObservabilityInitializer {
    fn name(&self) -> String {
        "observability".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, _ctx: &AppContext) -> Result<AxumRouter> {
        Ok(router
            .layer(axum::middleware::from_fn(crate::track_http_metrics))
            // outside the middleware above: its span is the one the middleware fills with the trace id
            .layer(crate::OtelAxumLayer::default()))
    }
}
