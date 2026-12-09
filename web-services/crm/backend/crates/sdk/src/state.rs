//! The state every handler gets.
use std::sync::Arc;

use sqlx::PgPool;

use crate::{auth::Directory, Registry};

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub config: Arc<Config>,
    /// the modules of this build
    pub registry: Arc<Registry>,
    /// sessions and workspaces, answered by the core
    pub directory: Arc<dyn Directory>,
}

/// The settings of the installation (environment variables).
#[derive(Debug, Clone)]
pub struct Config {
    /// the public address of the app, `APP_URL`, else `HOST` (the name the lab's staging and production stacks give it), `http://localhost:5173` by default
    pub app_url: String,
    /// `local`, `stage` or `prod` (`DEPLOYMENT_ENV`, `local` by default)
    pub deployment_env: String,
}

impl Config {
    #[must_use]
    pub fn from_env() -> Self {
        Self {
            app_url: Self::var("APP_URL").or_else(|| Self::var("HOST")).unwrap_or_else(|| "http://localhost:5173".into()).trim_end_matches('/').to_string(),
            deployment_env: Self::var("DEPLOYMENT_ENV").unwrap_or_else(|| "local".into()),
        }
    }

    /// A non-empty environment variable. A module reads its own settings this way (`REPORTS_...`).
    #[must_use]
    pub fn var(key: &str) -> Option<String> {
        std::env::var(key).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
    }

    #[must_use]
    pub fn is_production(&self) -> bool {
        self.deployment_env == "prod"
    }

    /// Demo data is allowed (local stack and staging).
    #[must_use]
    pub fn allows_demo_data(&self) -> bool {
        matches!(self.deployment_env.as_str(), "local" | "stage")
    }

    /// The public demo (`POST /api/demo`): `DEMO=on|off`, by default on where demo data is allowed (local stack and staging).
    #[must_use]
    pub fn demo_enabled(&self) -> bool {
        match Self::var("DEMO").as_deref() {
            Some("on" | "1" | "true") => true,
            Some(_) => false,
            None => self.allows_demo_data(),
        }
    }

    #[must_use]
    pub fn secure_cookies(&self) -> bool {
        self.app_url.starts_with("https://")
    }
}
