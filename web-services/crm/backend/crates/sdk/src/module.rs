//! The contract of a module and the registry of the modules of a build.
use std::sync::Arc;

use axum::Router;
use serde::Serialize;

use sqlx::PgConnection;
use uuid::Uuid;

use crate::{records::RecordKind, ApiResult, AppState, Event, Role, StatSource};

/// One SQL migration of a module. Versions are per module (1, 2, 3, ...); a migration that ran must never change (the server checks its checksum).
#[derive(Debug, Clone)]
pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

/// The migrations of a module from its `migrations/` folder: `migrations![1 => "0001_contacts.sql", 2 => "0002_tags.sql"]`.
#[macro_export]
macro_rules! migrations {
    ($($version:literal => $file:literal),* $(,)?) => {
        vec![$($crate::Migration {
            version: $version,
            name: $file,
            sql: include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/migrations/", $file)),
        }),*]
    };
}

/// A permission of a module. `code` is `<module id>.<action>`; `default_roles` get it when it first appears (later changes of the roles are kept).
#[derive(Debug, Clone)]
pub struct Permission {
    pub code: &'static str,
    pub label: &'static str,
    pub default_roles: &'static [Role],
}

/// The workspace of one visitor of the demo (`POST /api/demo`, "Try the demo" on the landing): a throwaway account that owns it, both deleted after a day.
#[derive(Debug, Clone, Copy)]
pub struct DemoWorkspace {
    pub workspace_id: Uuid,
    pub owner_id: Uuid,
}

/// A part of the CRM. Everything has a default except [`Module::id`], so a module implements only what it brings.
#[async_trait::async_trait]
pub trait Module: Send + Sync + 'static {
    /// lower case, `[a-z0-9_-]`: the key of its migrations, the prefix of its permissions and events, its routes at `/api/<id>`
    fn id(&self) -> &'static str;

    fn label(&self) -> &'static str {
        self.id()
    }

    fn version(&self) -> &'static str {
        "0.1.0"
    }

    fn migrations(&self) -> Vec<Migration> {
        Vec::new()
    }

    fn permissions(&self) -> Vec<Permission> {
        Vec::new()
    }

    /// The permissions of the admin of the installation (/app/admin) this module brings: `<id>.<model>.<action>` (`contacts.records.list`). They are written at
    /// every start as built-in ones (the admin cannot rename or delete them), the role `admin` has them all, an administrator gives them to other roles.
    /// The module's admin routes check them with the [`crate::Admin`] extractor; its admin pages are in its UI package (`admin` of `defineModule`).
    fn admin_permissions(&self) -> &'static [&'static str] {
        &[]
    }

    /// The routes, mounted at `/api/<id>`.
    fn router(&self) -> Option<Router<AppState>> {
        None
    }

    /// The kinds of records other modules may link to (see [`crate::records`]).
    fn record_kinds(&self) -> Vec<RecordKind> {
        Vec::new()
    }

    /// Counters for reports and dashboards.
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        Vec::new()
    }

    /// Event kinds this module handles: `contacts.created`, `contacts.*` or `*`.
    fn subscribes(&self) -> &'static [&'static str] {
        &[]
    }

    async fn on_event(&self, _state: &AppState, _event: &Event) -> ApiResult<()> {
        Ok(())
    }

    /// Sample data for a new demo workspace. Called in module order inside the transaction that creates the workspace (the core first), so a module
    /// sees the core's people and companies. Insert directly: demo data sends no events.
    async fn demo_data(&self, _tx: &mut PgConnection, _demo: &DemoWorkspace) -> ApiResult<()> {
        Ok(())
    }

    /// After the migrations, before the server listens.
    async fn on_startup(&self, _state: &AppState) -> ApiResult<()> {
        Ok(())
    }
}

/// What the frontend and the reports learn about a module.
#[derive(Debug, Clone, Serialize)]
pub struct ModuleInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub version: &'static str,
}

/// The modules of this build in their order: the parts of the core first, then the modules in the order the binary gave.
pub struct Registry {
    modules: Vec<Arc<dyn Module>>,
    stats: Vec<Arc<dyn StatSource>>,
    record_kinds: Vec<RecordKind>,
}

impl Registry {
    /// The server builds it after checking the modules; `modules` is already in order.
    #[must_use]
    pub fn new(modules: Vec<Arc<dyn Module>>) -> Self {
        let stats = modules.iter().flat_map(|m| m.stats()).collect();
        let record_kinds = modules.iter().flat_map(|m| m.record_kinds()).collect();
        Self { modules, stats, record_kinds }
    }

    #[must_use]
    pub fn modules(&self) -> &[Arc<dyn Module>] {
        &self.modules
    }

    #[must_use]
    pub fn has(&self, id: &str) -> bool {
        self.modules.iter().any(|m| m.id() == id)
    }

    #[must_use]
    pub fn stats(&self) -> &[Arc<dyn StatSource>] {
        &self.stats
    }

    /// The kinds of records of every module, in module order.
    #[must_use]
    pub fn record_kinds(&self) -> &[RecordKind] {
        &self.record_kinds
    }

    #[must_use]
    pub fn record_kind(&self, kind: &str) -> Option<&RecordKind> {
        self.record_kinds.iter().find(|k| k.kind == kind)
    }

    /// The admin permissions of every module (see [`Module::admin_permissions`]).
    #[must_use]
    pub fn admin_permissions(&self) -> Vec<&'static str> {
        self.modules.iter().flat_map(|m| m.admin_permissions().iter().copied()).collect()
    }

    #[must_use]
    pub fn info(&self) -> Vec<ModuleInfo> {
        self.modules.iter().map(|m| ModuleInfo { id: m.id(), label: m.label(), version: m.version() }).collect()
    }
}
