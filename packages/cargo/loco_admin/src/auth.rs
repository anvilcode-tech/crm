//! Who is asking: the JWT of loco (`Authorization: Bearer <token>` or the cookie `auth_token`), then the account, then its permissions.
//!
//! The admin login issues the same kind of token as the cabinet of the service (same secret, `pid` of the account, `iat_ms`) plus a `sid` claim that names a
//! row of `admin_sessions`; ending that session (or "log out everywhere", or a changed password) kills the token. A token of the cabinet without `sid` is accepted
//! too, so a person signed in at `/app/login` opens `/app/admin` (the token is shared); it dies with `users.tokens_valid_after`.
//!
//! Service routes use the extractor [`Admin`]:
//!
//! ```ignore
//! async fn queue(admin: Admin, State(ctx): State<AppContext>) -> Result<Response, ApiError> {
//!     admin.require("teamfind.moderation.list")?; // 401 comes from the extractor, 403 from here
//!     ...
//! }
//! ```
use crate::{
    catalog::ADMIN_ROLE,
    error::ApiError,
    store::{self, UserRow},
};
use axum::{extract::FromRequestParts, http::request::Parts};
use loco_rs::{app::AppContext, auth::jwt};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use uuid::Uuid;

pub const AUTH_COOKIE: &str = "auth_token";

/// The signed-in person of a request.
#[derive(Debug, Clone)]
pub struct Admin {
    pub user: UserRow,
    /// The admin session of the token (`None` for a token of the cabinet).
    pub session_id: Option<Uuid>,
    pub roles: Vec<String>,
    /// The effective permission names (the `admin` role has every one that exists).
    pub permissions: BTreeSet<String>,
}

impl Admin {
    pub fn is_superuser(&self) -> bool {
        self.roles.iter().any(|r| r == ADMIN_ROLE)
    }
    /// Does this person pass the check of one permission? The `admin` role passes every one.
    pub fn can(&self, permission: &str) -> bool {
        self.is_superuser() || self.permissions.contains(permission)
    }
    /// 403 `forbidden: <permission>` unless the person has it.
    pub fn require(&self, permission: &str) -> Result<(), ApiError> {
        if self.can(permission) {
            Ok(())
        } else {
            Err(ApiError::forbidden(permission))
        }
    }
    /// Does the person open the admin at all: the `admin` role, or any permission.
    pub fn can_manage(&self) -> bool {
        self.is_superuser() || !self.permissions.is_empty()
    }
}

fn bearer_or_cookie(parts: &Parts) -> Option<String> {
    let headers = &parts.headers;
    if let Some(v) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        if let Some(t) = v.strip_prefix("Bearer ") {
            return Some(t.trim().to_string());
        }
    }
    headers.get("cookie").and_then(|v| v.to_str().ok()).and_then(|c| c.split(';').filter_map(|p| p.trim().split_once('=')).find(|(k, _)| *k == AUTH_COOKIE).map(|(_, v)| v.to_string()))
}

/// Resolves a token to a person (or `None`): signature and expiry, the account, `tokens_valid_after`, a confirmed address, the admin session.
pub async fn identify(ctx: &AppContext, token: &str) -> Result<Option<Admin>, ApiError> {
    let jwt_cfg = ctx.config.get_jwt_config()?;
    let Ok(data) = jwt::JWT::new(&jwt_cfg.secret).validate(token) else { return Ok(None) };
    let Ok(pid) = Uuid::parse_str(&data.claims.pid) else { return Ok(None) };
    let Some(user) = store::user_by_pid(&ctx.db, pid).await? else { return Ok(None) };
    let issued = data.claims.claims.get("iat_ms").and_then(Value::as_i64).unwrap_or(0);
    if user.tokens_valid_after.is_some_and(|after| issued < after.timestamp_millis()) || user.email_verified_at.is_none() {
        return Ok(None);
    }
    let session_id = match data.claims.claims.get("sid").and_then(Value::as_str) {
        Some(s) => {
            let Ok(sid) = Uuid::parse_str(s) else { return Ok(None) };
            if !store::touch_session(&ctx.db, sid, user.id).await? {
                return Ok(None);
            }
            Some(sid)
        }
        None => None,
    };
    let permissions: BTreeSet<String> = store::permissions_of(&ctx.db, &user).await?.into_iter().collect();
    let roles = user.roles();
    Ok(Some(Admin { user, session_id, roles, permissions }))
}

impl FromRequestParts<AppContext> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, ctx: &AppContext) -> Result<Self, ApiError> {
        let token = bearer_or_cookie(parts).ok_or_else(ApiError::unauthorized)?;
        identify(ctx, &token).await?.ok_or_else(ApiError::unauthorized)
    }
}

/// A token for an account: the claims of the cabinet (`pid`, `iat_ms`) and, for an admin session, its `sid`.
pub fn issue_token(ctx: &AppContext, pid: Uuid, sid: Option<Uuid>) -> Result<String, ApiError> {
    let cfg = ctx.config.get_jwt_config()?;
    let mut claims = Map::new();
    claims.insert("iat_ms".into(), json!(chrono::Utc::now().timestamp_millis()));
    if let Some(sid) = sid {
        claims.insert("sid".into(), json!(sid.to_string()));
    }
    jwt::JWT::new(&cfg.secret).generate_token(cfg.expiration, pid.to_string(), claims).map_err(|e| {
        tracing::error!(error = %e, "admin: could not sign a token");
        ApiError::new(500, "internal error")
    })
}

/// Opens an admin session for an account and returns its token. The login of the admin uses it; a service may call it from its own login so that the cabinet
/// sessions are listed (and can be ended) in the admin too.
pub async fn open_session(ctx: &AppContext, user: &UserRow, device: &str, ip: &str) -> Result<(String, Uuid), ApiError> {
    let ttl = ctx.config.get_jwt_config()?.expiration;
    let sid = store::insert_session(&ctx.db, user.id, device, ip, ttl).await?;
    Ok((issue_token(ctx, user.pid, Some(sid))?, sid))
}

/// `device_label` of packages/auth: "Chrome · macOS" from a user agent.
pub fn device_label(ua: &str) -> String {
    let browser = if ua.contains("Edg/") {
        "Edge"
    } else if ua.contains("Firefox/") {
        "Firefox"
    } else if ua.contains("Chrome/") {
        "Chrome"
    } else if ua.contains("Safari/") {
        "Safari"
    } else if ua.is_empty() {
        "Unknown"
    } else {
        "Other"
    };
    let os = if ua.contains("iPhone") || ua.contains("iPad") {
        "iOS"
    } else if ua.contains("Android") {
        "Android"
    } else if ua.contains("Mac OS X") {
        "macOS"
    } else if ua.contains("Windows") {
        "Windows"
    } else if ua.contains("Linux") {
        "Linux"
    } else {
        ""
    };
    if os.is_empty() {
        browser.to_string()
    } else {
        format!("{browser} · {os}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_labels() {
        assert_eq!(device_label("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36"), "Chrome · macOS");
        assert_eq!(device_label(""), "Unknown");
    }
}
