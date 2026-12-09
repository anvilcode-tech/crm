//! The core of AnvilCRM. It is a module like any other (id `core`, routes merged at `/api`), plus [`CoreDirectory`], the answer to "who is this and in which
//! workspace" that the SDK extractors ask. The people and companies ([`contacts::Contacts`], id `contacts`) are a second part of the core: every build
//! has both ([`parts`]), and the other modules depend on them and on nothing else.
mod accounts;
pub mod admin;
mod admin_modules;
pub mod contacts;
mod demo;
mod directory;
mod routes;
pub mod records;
pub mod teams;

pub use accounts::{ensure_admin, hash_password, upsert_user};
pub use directory::CoreDirectory;

use anvilcrm_sdk::prelude::*;

/// The ids of the parts of the core: always in the build, never switched off, the only tables other modules may reference.
pub const PARTS: [&str; 2] = ["core", "contacts"];

/// The parts of the core in their order (the server puts them before the modules of the build).
#[must_use]
pub fn parts() -> Vec<std::sync::Arc<dyn Module>> {
    vec![std::sync::Arc::new(CoreModule), std::sync::Arc::new(contacts::Contacts)]
}

pub struct CoreModule;

#[async_trait]
impl Module for CoreModule {
    fn id(&self) -> &'static str {
        "core"
    }
    fn label(&self) -> &'static str {
        "Core"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_core.sql", 2 => "0002_admin.sql", 3 => "0003_teams.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "core.members.view", label: "See the members of the workspace", default_roles: &Role::ALL },
            Permission { code: "core.members.manage", label: "Add and remove members", default_roles: &[Role::Owner, Role::Admin] },
            Permission { code: "core.teams.manage", label: "Make teams and positions, give members their positions", default_roles: &[Role::Owner, Role::Admin] },
            Permission { code: "core.workspace.manage", label: "Rename the workspace", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(routes::router())
    }
    async fn on_startup(&self, state: &AppState) -> ApiResult<()> {
        admin::sync_builtin(&state.db, &state.registry).await?;
        ensure_admin(&state.db).await
    }
}
