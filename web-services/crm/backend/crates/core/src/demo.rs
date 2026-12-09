//! The public demo (`POST /api/demo`, "Try the demo" on the landing): a throwaway account `demo-<id>@demo.invalid` ("Demo User", a password nobody knows)
//! that owns a new workspace "Demo shop", filled by every module of the build ([`Module::demo_data`]), and a session for it. A day later the next demo
//! deletes the account and its workspace (the module tables go with it, `ON DELETE CASCADE`). Off on production unless `DEMO=on`.
use anvilcrm_sdk::prelude::*;
use axum::http::HeaderMap;

use crate::accounts::{hash_password, open_session, Client};

/// The e-mail domain of the demo accounts (`.invalid` never resolves): `/api/me` answers `demo: true` for them.
pub const DEMO_DOMAIN: &str = "@demo.invalid";
/// At most this many demo accounts live at once.
const MAX_LIVE: i64 = 500;

pub async fn start(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    if !state.config.demo_enabled() {
        return Err(ApiError::not_found("Demo"));
    }
    clean_up(&state).await?;
    let live: i64 = sqlx::query_scalar("SELECT count(*) FROM users WHERE email LIKE '%' || $1").bind(DEMO_DOMAIN).fetch_one(&state.db).await?;
    if live >= MAX_LIVE {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "Too many demos are open, try again later"));
    }
    let email = format!("demo-{}{DEMO_DOMAIN}", &Uuid::new_v4().simple().to_string()[..12]);
    let hash = hash_password(&Uuid::new_v4().to_string())?;

    let mut tx = state.db.begin().await?;
    let owner_id: Uuid = sqlx::query_scalar("INSERT INTO users (email, name, password_hash) VALUES ($1, 'Demo User', $2) RETURNING id")
        .bind(&email)
        .bind(hash)
        .fetch_one(&mut *tx)
        .await?;
    let workspace_id: Uuid = sqlx::query_scalar("INSERT INTO workspaces (name, created_by) VALUES ('Demo shop', $1) RETURNING id").bind(owner_id).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')").bind(workspace_id).bind(owner_id).execute(&mut *tx).await?;
    let demo = DemoWorkspace { workspace_id, owner_id };
    for m in state.registry.modules() {
        m.demo_data(&mut tx, &demo).await?;
    }
    tx.commit().await?;

    let (token, _) = open_session(&state.db, owner_id, &Client::of(&headers)).await?;
    let viewer = Viewer { id: owner_id, email, name: "Demo User".into(), is_admin: false };
    Ok(crate::routes::signed_in(&state, token, viewer))
}

/// The demo accounts older than a day, with their workspaces.
async fn clean_up(state: &AppState) -> ApiResult<()> {
    let old = "SELECT id FROM users WHERE email LIKE '%' || $1 AND created_at < now() - interval '1 day'";
    sqlx::query(&format!("DELETE FROM workspaces WHERE created_by IN ({old})")).bind(DEMO_DOMAIN).execute(&state.db).await?;
    let gone = sqlx::query(&format!("DELETE FROM users WHERE id IN ({old})")).bind(DEMO_DOMAIN).execute(&state.db).await?;
    if gone.rows_affected() > 0 {
        tracing::info!(deleted = gone.rows_affected(), "demo: old demo accounts deleted");
    }
    Ok(())
}
