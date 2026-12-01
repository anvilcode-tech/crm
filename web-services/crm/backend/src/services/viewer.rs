//! The signed-in person of a request: the JWT of loco (the `Authorization: Bearer` header or the HttpOnly cookie `auth_token`), checked by `loco_admin`: the signature,
//! the account, a confirmed address, `users.tokens_valid_after` (a token issued before "log out everywhere" or a password change is dead, whatever its expiry) and, for a
//! token that carries a session id (`sid`, every login makes one), that its row of `admin_sessions` is still there: the admin ends a session on its Sessions page.
use axum::{extract::FromRequestParts, http::request::Parts};
use loco_rs::prelude::*;
use uuid::Uuid;

use crate::{api::ApiError, models::users};

pub struct Viewer(pub users::Model);

/// The token of a request: `Authorization: Bearer <token>` or the cookie `auth_token`.
#[must_use]
pub fn token_of(parts: &Parts) -> Option<String> {
    if let Some(t) = parts.headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")) {
        return Some(t.trim().to_string());
    }
    parts.headers.get("cookie").and_then(|v| v.to_str().ok()).and_then(|c| c.split(';').filter_map(|p| p.trim().split_once('=')).find(|(k, _)| *k == loco_admin::auth::AUTH_COOKIE).map(|(_, v)| v.to_string()))
}

/// The person and the session of a token (`None` for a token without one).
pub async fn identify(ctx: &AppContext, parts: &Parts) -> Result<(users::Model, Option<Uuid>), ApiError> {
    let token = token_of(parts).ok_or_else(ApiError::unauthorized)?;
    let who = loco_admin::auth::identify(ctx, &token).await.map_err(|_| ApiError::unauthorized())?.ok_or_else(ApiError::unauthorized)?;
    let user = users::Model::find_by_pid(&ctx.db, &who.user.pid.to_string()).await.map_err(|_| ApiError::unauthorized())?;
    Ok((user, who.session_id))
}

impl FromRequestParts<AppContext> for Viewer {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, ctx: &AppContext) -> Result<Self, ApiError> {
        Ok(Self(identify(ctx, parts).await?.0))
    }
}

/// The device and the address of a request, for the Sessions page of the admin: the label of the user agent ("Chrome · macOS") and the client address behind traefik.
#[must_use]
pub fn client_of(headers: &axum::http::HeaderMap) -> (String, String) {
    let ua = headers.get("user-agent").and_then(|v| v.to_str().ok()).unwrap_or_default();
    (loco_admin::auth::device_label(ua), super::rate::client_ip(headers))
}

/// A new session for a person who signed in: a row of `admin_sessions` (the admin lists it and can end it), its id goes into the token as the claim `sid`.
///
/// # Errors
/// When the session row or the token cannot be made.
pub async fn open_session(ctx: &AppContext, user: &users::Model, headers: &axum::http::HeaderMap) -> Result<String> {
    let row = loco_admin::store::user_by_id(&ctx.db, user.id).await?.ok_or_else(|| Error::string("the account is gone"))?;
    let (device, ip) = client_of(headers);
    let (token, _) = loco_admin::open_session(ctx, &row, &device, &ip).await.map_err(|e| Error::string(&e.message))?;
    Ok(token)
}

/// Ends the session of a request (a sign out): its row of `admin_sessions` goes.
pub async fn end_session(ctx: &AppContext, parts: &Parts) {
    if let Ok((_, Some(sid))) = identify(ctx, parts).await {
        let _ = loco_admin::store::delete_session(&ctx.db, sid).await;
    }
}
