//! Who makes a request and in which workspace. The SDK only defines the shapes and the extractors; the core answers the questions through [`Directory`],
//! so a module never touches the tables of users and sessions.
use std::{collections::HashSet, sync::Arc};

use axum::{
    extract::FromRequestParts,
    http::{request::Parts, HeaderMap},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{ApiError, ApiResult, AppState};

/// The cookie of a session (the API also takes `Authorization: Bearer <token>`).
pub const SESSION_COOKIE: &str = "anvilcrm_session";
/// The header that names the workspace of a request; without it the person's first workspace.
pub const WORKSPACE_HEADER: &str = "x-workspace";

/// The signed-in person.
#[derive(Debug, Clone, Serialize)]
pub struct Viewer {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    /// the administrator of the installation (`APP_ADMIN_LOGIN`)
    pub is_admin: bool,
}

/// The role of a person in a workspace. A permission lists the roles that get it by default.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Admin,
    Member,
}

impl Role {
    pub const ALL: [Self; 3] = [Self::Owner, Self::Admin, Self::Member];

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Member => "member",
        }
    }

    #[must_use]
    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|r| r.as_str() == s)
    }
}

/// A request inside one workspace: the person, their role and what the role may do.
#[derive(Debug, Clone)]
pub struct Scope {
    pub workspace_id: Uuid,
    pub role: Role,
    pub viewer: Viewer,
    pub permissions: Arc<HashSet<String>>,
}

impl Scope {
    #[must_use]
    pub fn can(&self, permission: &str) -> bool {
        self.permissions.contains(permission)
    }

    /// 403 unless the role of the person has the permission.
    pub fn require(&self, permission: &str) -> ApiResult<()> {
        if self.can(permission) { Ok(()) } else { Err(ApiError::forbidden()) }
    }
}

/// A person in the admin of the installation (/app/admin): their global roles and their effective permissions `module.model.action`. The role `admin` is the
/// superuser and passes every check. A module's admin routes take it as an extractor (401 without a session) and call [`Admin::require`].
#[derive(Debug, Clone)]
pub struct Admin {
    pub viewer: Viewer,
    pub roles: Vec<String>,
    pub permissions: Arc<HashSet<String>>,
}

impl Admin {
    #[must_use]
    pub fn superuser(&self) -> bool {
        self.roles.iter().any(|r| r == "admin")
    }

    #[must_use]
    pub fn can(&self, permission: &str) -> bool {
        self.superuser() || self.permissions.contains(permission)
    }

    /// 403 `forbidden: <permission>` (the message of the shared admin) unless the person has it.
    pub fn require(&self, permission: &str) -> ApiResult<()> {
        if self.can(permission) { Ok(()) } else { Err(ApiError::new(axum::http::StatusCode::FORBIDDEN, format!("forbidden: {permission}"))) }
    }
}

/// The parts of an admin permission `module.model.action`: three parts of lower-case letters, digits and dashes, each starting with a letter, at most 32
/// characters; `None` for anything else.
#[must_use]
pub fn parse_admin_permission(name: &str) -> Option<(&str, &str, &str)> {
    let part = |p: &str| {
        let mut chars = p.chars();
        matches!(chars.next(), Some('a'..='z')) && p.len() <= 32 && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    };
    let mut it = name.split('.');
    let (Some(a), Some(b), Some(c), None) = (it.next(), it.next(), it.next(), it.next()) else { return None };
    (part(a) && part(b) && part(c)).then_some((a, b, c))
}

/// The identity side of the core, as the modules see it.
#[async_trait::async_trait]
pub trait Directory: Send + Sync {
    /// The person of a session token, `None` for an unknown or expired one.
    async fn viewer(&self, token: &str) -> ApiResult<Option<Viewer>>;
    /// The workspace of a request: the one named (404 `Workspace not found` when the person is not a member) or the person's first one (409 `Create a workspace first`).
    async fn scope(&self, viewer: &Viewer, workspace: Option<Uuid>) -> ApiResult<Scope>;
    /// The global roles and admin permissions of a person.
    async fn admin(&self, viewer: &Viewer) -> ApiResult<Admin>;
}

/// The token of a request: `Authorization: Bearer <token>`, else the session cookie.
#[must_use]
pub fn token_of(headers: &HeaderMap) -> Option<String> {
    if let Some(t) = headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")) {
        return Some(t.trim().to_string());
    }
    headers
        .get_all("cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|c| c.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find(|(k, _)| *k == SESSION_COOKIE)
        .map(|(_, v)| v.to_string())
}

impl FromRequestParts<AppState> for Viewer {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        if let Some(v) = parts.extensions.get::<Self>() {
            return Ok(v.clone());
        }
        let token = token_of(&parts.headers).ok_or_else(ApiError::unauthorized)?;
        let viewer = state.directory.viewer(&token).await?.ok_or_else(ApiError::unauthorized)?;
        parts.extensions.insert(viewer.clone());
        Ok(viewer)
    }
}

impl FromRequestParts<AppState> for Scope {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let viewer = Viewer::from_request_parts(parts, state).await?;
        let named = match parts.headers.get(WORKSPACE_HEADER).and_then(|v| v.to_str().ok()).map(str::trim).filter(|v| !v.is_empty()) {
            Some(raw) => Some(Uuid::parse_str(raw).map_err(|_| ApiError::not_found("Workspace"))?),
            None => None,
        };
        state.directory.scope(&viewer, named).await
    }
}

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let viewer = Viewer::from_request_parts(parts, state).await?;
        state.directory.admin(&viewer).await
    }
}
