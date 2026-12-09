//! The core API (at `/api`): sign up, sign in, sign out, the demo, me, workspaces, members, the modules of the build; teams and positions in `teams.rs`, the
//! record registry in `records.rs`.
use anvilcrm_sdk::{auth::{token_of, SESSION_COOKIE}, prelude::*};
use axum::http::{header, HeaderMap};
use serde::{Deserialize, Serialize};

use crate::accounts::{close_session, hash_password, open_session, verify_password, Client, IS_ADMIN_SQL, SESSION_DAYS};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/register", post(register))
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/demo", post(crate::demo::start))
        .route("/me", get(me))
        .route("/modules", get(modules))
        .route("/workspaces", get(workspaces).post(create_workspace))
        .route("/workspace", get(workspace).put(rename_workspace))
        .route("/workspace/members", get(members).post(add_member))
        .route("/workspace/members/{user_id}", delete(remove_member))
        .merge(crate::teams::router())
        .merge(crate::records::router())
        .nest("/admin", crate::admin::router())
}

#[derive(Debug, Serialize, sqlx::FromRow)]
struct WorkspaceRow {
    id: Uuid,
    name: String,
    role: String,
}

async fn my_workspaces(state: &AppState, user: Uuid) -> ApiResult<Vec<WorkspaceRow>> {
    Ok(sqlx::query_as(
        "SELECT w.id, w.name, m.role FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1 ORDER BY m.joined_at, w.id",
    )
    .bind(user)
    .fetch_all(&state.db)
    .await?)
}

pub(crate) fn session_cookie(state: &AppState, token: &str, max_age: i64) -> String {
    let secure = if state.config.secure_cookies() { "; Secure" } else { "" };
    format!("{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}")
}

pub(crate) fn signed_in(state: &AppState, token: String, viewer: Viewer) -> Response {
    let cookie = session_cookie(state, &token, SESSION_DAYS * 86_400);
    ([(header::SET_COOKIE, cookie)], Json(json!({ "token": token, "user": viewer }))).into_response()
}

#[derive(Deserialize)]
struct RegisterInput {
    email: String,
    name: String,
    password: String,
}

async fn register(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<RegisterInput>) -> ApiResult<Response> {
    // SIGNUP=closed: an installation for one team, its people are added by the administrator (/app/admin)
    if anvilcrm_sdk::Config::var("SIGNUP").is_some_and(|v| v.eq_ignore_ascii_case("closed")) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Sign-up is closed on this installation"));
    }
    let email = b.email.trim().to_lowercase();
    let name = b.name.trim();
    if !email.contains('@') || email.starts_with('@') || email.ends_with('@') {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    if b.password.chars().count() < 8 {
        return Err(ApiError::bad_request("The password needs at least 8 characters"));
    }
    let hash = hash_password(&b.password)?;
    let id: Uuid = sqlx::query_scalar("INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id")
        .bind(&email)
        .bind(name)
        .bind(hash)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| ApiError::conflict("This email is already registered"))?;
    let (token, _) = open_session(&state.db, id, &Client::of(&headers)).await?;
    Ok(signed_in(&state, token, Viewer { id, email, name: name.to_string(), is_admin: false }))
}

#[derive(Deserialize)]
struct LoginInput {
    email: String,
    password: String,
}

async fn login(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<LoginInput>) -> ApiResult<Response> {
    let row: Option<(Uuid, String, String, bool, String)> =
        sqlx::query_as(&format!("SELECT u.id, u.email, u.name, {IS_ADMIN_SQL}, u.password_hash FROM users u WHERE u.email = $1"))
            .bind(b.email.trim().to_lowercase())
            .fetch_optional(&state.db)
            .await?;
    let wrong = || ApiError::new(StatusCode::UNAUTHORIZED, "Wrong email or password");
    let (id, email, name, is_admin, hash) = row.ok_or_else(wrong)?;
    if !verify_password(&b.password, &hash) {
        return Err(wrong());
    }
    let (token, _) = open_session(&state.db, id, &Client::of(&headers)).await?;
    Ok(signed_in(&state, token, Viewer { id, email, name, is_admin }))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    if let Some(token) = token_of(&headers) {
        close_session(&state.db, &token).await?;
    }
    Ok(([(header::SET_COOKIE, session_cookie(&state, "", 0))], StatusCode::NO_CONTENT).into_response())
}

/// The person, their workspaces and whether they open the admin (the role `admin` or any permission of the admin).
async fn me(State(state): State<AppState>, viewer: Viewer) -> ApiResult<Json<Value>> {
    let workspaces = my_workspaces(&state, viewer.id).await?;
    let can_admin = viewer.is_admin || !crate::admin::permissions_of(&state.db, viewer.id).await?.is_empty();
    let demo = viewer.email.ends_with(crate::demo::DEMO_DOMAIN);
    Ok(Json(json!({ "user": viewer, "workspaces": workspaces, "can_admin": can_admin, "demo": demo })))
}

async fn modules(State(state): State<AppState>) -> Json<Value> {
    Json(json!(state.registry.info()))
}

async fn workspaces(State(state): State<AppState>, viewer: Viewer) -> ApiResult<Json<Vec<WorkspaceRow>>> {
    Ok(Json(my_workspaces(&state, viewer.id).await?))
}

#[derive(Deserialize)]
struct WorkspaceInput {
    name: String,
}

fn workspace_name(raw: &str) -> ApiResult<String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    Ok(name.chars().take(120).collect())
}

async fn create_workspace(State(state): State<AppState>, viewer: Viewer, ApiJson(b): ApiJson<WorkspaceInput>) -> ApiResult<Response> {
    let name = workspace_name(&b.name)?;
    let mut tx = state.db.begin().await?;
    let id: Uuid = sqlx::query_scalar("INSERT INTO workspaces (name, created_by) VALUES ($1, $2) RETURNING id").bind(&name).bind(viewer.id).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')").bind(id).bind(viewer.id).execute(&mut *tx).await?;
    emit(&mut *tx, id, Some(viewer.id), "core.workspace_created", json!({ "name": name })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(WorkspaceRow { id, name, role: "owner".into() })).into_response())
}

/// The current workspace with the role and the permissions of the person: the frontend hides what the role may not do.
async fn workspace(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Value>> {
    let name: String = sqlx::query_scalar("SELECT name FROM workspaces WHERE id = $1").bind(s.workspace_id).fetch_one(&state.db).await?;
    let mut permissions: Vec<&String> = s.permissions.iter().collect();
    permissions.sort();
    Ok(Json(json!({ "id": s.workspace_id, "name": name, "role": s.role, "permissions": permissions })))
}

async fn rename_workspace(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<WorkspaceInput>) -> ApiResult<Json<Value>> {
    s.require("core.workspace.manage")?;
    let name = workspace_name(&b.name)?;
    sqlx::query("UPDATE workspaces SET name = $2 WHERE id = $1").bind(s.workspace_id).bind(&name).execute(&state.db).await?;
    Ok(Json(json!({ "id": s.workspace_id, "name": name })))
}

#[derive(Serialize, sqlx::FromRow)]
struct MemberRow {
    user_id: Uuid,
    email: String,
    name: String,
    role: String,
    joined_at: DateTime<Utc>,
    position_id: Option<Uuid>,
    position: Option<String>,
    /// the names of the member's teams
    teams: Vec<String>,
}

async fn members(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<MemberRow>>> {
    s.require("core.members.view")?;
    Ok(Json(
        sqlx::query_as(
            "SELECT u.id AS user_id, u.email, u.name, m.role, m.joined_at, m.position_id, p.name AS position,
                    COALESCE((SELECT array_agg(t.name ORDER BY lower(t.name)) FROM workspace_team_members tm JOIN workspace_teams t ON t.id = tm.team_id
                               WHERE t.workspace_id = m.workspace_id AND tm.user_id = m.user_id), '{}') AS teams
               FROM workspace_members m JOIN users u ON u.id = m.user_id LEFT JOIN workspace_positions p ON p.id = m.position_id
              WHERE m.workspace_id = $1 ORDER BY m.joined_at",
        )
        .bind(s.workspace_id)
        .fetch_all(&state.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct MemberInput {
    email: String,
    role: Role,
}

/// Adds a person who already has an account. Only the owner hands out the owner role.
async fn add_member(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<MemberInput>) -> ApiResult<Response> {
    s.require("core.members.manage")?;
    if b.role == Role::Owner && s.role != Role::Owner {
        return Err(ApiError::forbidden());
    }
    let user: Option<Uuid> = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(b.email.trim().to_lowercase()).fetch_optional(&state.db).await?;
    let user = user.ok_or_else(|| ApiError::not_found("Account"))?;
    sqlx::query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role")
        .bind(s.workspace_id)
        .bind(user)
        .bind(b.role.as_str())
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn remove_member(State(state): State<AppState>, s: Scope, Path(user_id): Path<Uuid>) -> ApiResult<Response> {
    if user_id != s.viewer.id {
        s.require("core.members.manage")?;
    }
    let owners: i64 = sqlx::query_scalar("SELECT count(*) FROM workspace_members WHERE workspace_id = $1 AND role = 'owner' AND user_id <> $2")
        .bind(s.workspace_id)
        .bind(user_id)
        .fetch_one(&state.db)
        .await?;
    if owners == 0 {
        return Err(ApiError::bad_request("A workspace keeps at least one owner"));
    }
    let mut tx = state.db.begin().await?;
    crate::teams::forget_member(&mut tx, s.workspace_id, user_id).await?;
    sqlx::query("DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2").bind(s.workspace_id).bind(user_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}
