//! The public contract of AnvilCRM.
//!
//! A module (built in or a third-party crate) implements [`Module`] and is handed to `anvilcrm_server::run`. It brings its own SQL migrations, permissions, routes
//! (mounted at `/api/<module id>`), counters for reports and event handlers. It never imports the core or another module: everything it needs is here.
//!
//! The rules a module follows:
//! - its tables carry `workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE`, and every query filters by the [`Scope`] of the request;
//! - it depends on the core and on nothing else (the star rule): foreign keys only to the tables of the core, never to another module's table (the server
//!   refuses such a build at start);
//! - its permission codes start with `<module id>.`;
//! - it talks to other modules through events ([`events::emit`]) and the [`Registry`], never by reading their tables;
//! - it links to a record of another module as `(link_kind, link_id)`, checked by [`records::check_link`], and declares its own kinds in [`Module::record_kinds`].
//!
//! The core tables a module may rely on: `users(id, email, name)`, `workspaces(id, name)`, `workspace_members(workspace_id, user_id, role)`, the teams
//! (`workspace_teams`, `workspace_positions`), the people and companies (`contacts`, `contacts_companies`) and the event outbox `anvil_events`.

pub mod auth;
pub mod error;
pub mod events;
pub mod module;
pub mod records;
pub mod state;
pub mod stats;

pub use async_trait::async_trait;
pub use auth::{parse_admin_permission, Admin, Directory, Role, Scope, Viewer};
pub use error::{ApiError, ApiJson, ApiResult};
pub use events::Event;
pub use module::{DemoWorkspace, Migration, Module, ModuleInfo, Permission, Registry};
pub use records::{RecordKind, RecordRef};
pub use state::{AppState, Config};
pub use stats::{StatSource, TableCount};

// the versions every module shares
pub use {axum, chrono, serde_json, sqlx, uuid};

/// What a module usually needs: `use anvilcrm_sdk::prelude::*;`
pub mod prelude {
    pub use crate::{
        events::emit, migrations, async_trait, Admin, ApiError, ApiJson, ApiResult, AppState, DemoWorkspace, Event, Migration, Module, Permission, RecordKind, Role, Scope, StatSource, TableCount, Viewer,
    };
    pub use axum::{
        extract::{Path, Query, State},
        http::StatusCode,
        response::{IntoResponse, Response},
        routing::{delete, get, post, put},
        Json, Router,
    };
    pub use chrono::{DateTime, Utc};
    pub use serde_json::{json, Value};
    pub use std::sync::Arc;
    pub use uuid::Uuid;
}
