//! The administration of the installation at `/api/admin`: the contract of the shared admin (`packages/jsr/admin`, its in-page backend `server/api.ts` is the
//! reference): the same routes, bodies, statuses and messages. Lists answer `{ total, items }`; everything but `/login` needs a session (the bearer token or the
//! cookie of the cabinet: one session for both); every management route needs ONE permission `module.model.action`: 401 without a session, 403 without it.
//! The role `admin` passes every check.
//!
//! The roles and permissions here are global (who runs the installation), apart from the roles of a workspace (`owner` / `admin` / `member`).
//! System tasks are not built yet: their lists are empty. `GET /modules` (`admin_modules.rs`) shows the modules and their migrations. Modules add permissions (`Module::admin_permissions`) and their own admin routes (the `Admin` extractor).
use std::{
    collections::{HashMap, HashSet},
    sync::OnceLock,
};

use anvilcrm_sdk::{auth::token_of, parse_admin_permission as parse_permission, prelude::*, sqlx::PgPool, Registry};
use axum::http::{header, HeaderMap};
use serde::Deserialize;

use crate::accounts::{device_label, hash_password, open_session, token_hash, verify_password, Client, SESSION_DAYS};

/// The permissions of the shared admin, written at every start (they cannot be renamed or deleted; an administrator adds custom ones on top).
pub const BUILTIN: &[&str] = &[
    "auth.users.list",
    "auth.users.create",
    "auth.users.edit",
    "auth.users.remove",
    "auth.users.activate",
    "auth.roles.list",
    "auth.roles.create",
    "auth.roles.edit",
    "auth.roles.remove",
    "auth.permissions.list",
    "auth.permissions.create",
    "auth.permissions.edit",
    "auth.permissions.remove",
    "auth.sessions.list",
    "auth.sessions.remove",
    "system.tasks.list",
    "system.tasks.create",
    "system.tasks.edit",
    "system.tasks.remove",
    "system.tasks.run",
    "system.tasks.cancel",
    "system.modules.list",
];

/// The admin permissions of the modules of this build (`Module::admin_permissions`), set at the start: built-in like [`BUILTIN`].
static MODULE_PERMISSIONS: OnceLock<Vec<&'static str>> = OnceLock::new();

fn is_builtin(name: &str) -> bool {
    BUILTIN.contains(&name) || MODULE_PERMISSIONS.get().is_some_and(|m| m.contains(&name))
}

/// Writes the built-in permissions (the core's and those of the modules) and the role `admin` (start of the server).
pub async fn sync_builtin(db: &PgPool, registry: &Registry) -> ApiResult<()> {
    let modules = MODULE_PERMISSIONS.get_or_init(|| registry.admin_permissions());
    let all: Vec<&str> = BUILTIN.iter().chain(modules.iter()).copied().collect();
    sqlx::query("INSERT INTO admin_permissions (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING").bind(&all).execute(db).await?;
    sqlx::query("INSERT INTO admin_roles (name) VALUES ('admin') ON CONFLICT (name) DO NOTHING").execute(db).await?;
    Ok(())
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/logout-all", post(logout_all))
        .route("/me", get(me))
        .route("/access", get(access))
        .route("/users", get(users).post(create_user))
        .route("/users/{id}", get(user).put(update_user).delete(delete_user))
        .route("/users/{id}/roles", put(set_user_roles))
        .route("/users/{id}/sessions", get(user_sessions))
        .route("/roles", get(roles).post(create_role))
        .route("/roles/{id}", get(role).put(rename_role).delete(delete_role))
        .route("/roles/{id}/permissions", put(set_role_permissions))
        .route("/permissions", get(permissions).post(create_permission))
        .route("/permissions/{id}", get(permission).put(rename_permission).delete(delete_permission))
        .route("/sessions", get(sessions))
        .route("/sessions/{id}", delete(delete_session))
        .route("/tasks", get(tasks))
        .route("/tasks/handlers", get(tasks))
        .route("/tasks/actions", get(tasks))
        .route("/modules", get(crate::admin_modules::modules))
}

// --- errors and checks of the shared admin ------------------------------------------------------------------------------------------------------
fn err(status: StatusCode, message: impl Into<String>) -> ApiError {
    ApiError::new(status, message)
}
fn not_found(what: &str, id: impl std::fmt::Display) -> ApiError {
    err(StatusCode::NOT_FOUND, format!("not found: {what} {id}"))
}
fn list<T: serde::Serialize>(items: Vec<T>) -> Json<Value> {
    Json(json!({ "total": items.len(), "items": items }))
}

fn check_email(raw: &str) -> Option<String> {
    let e = raw.trim().to_lowercase();
    (e.contains('@') && e.len() >= 3).then_some(e)
}
fn check_role_name(raw: &str) -> Option<String> {
    let n = raw.trim();
    (!n.is_empty() && n.chars().count() <= 64 && !n.chars().any(char::is_whitespace)).then(|| n.to_string())
}
const ROLE_NAME_ERROR: &str = "role name must be 1–64 chars without spaces (e.g. `shop-admin`)";
const PERMISSION_ERROR: &str = "a permission is `module.model.action`: three parts of lowercase letters, digits and dashes (e.g. `auth.users.list`)";

// --- the person of the request -------------------------------------------------------------------------------------------------------------------
pub(crate) struct AdminMe {
    user_id: Uuid,
    session_id: Uuid,
    token: String,
    roles: Vec<String>,
    permissions: HashSet<String>,
}

impl AdminMe {
    fn superuser(&self) -> bool {
        self.roles.iter().any(|r| r == "admin")
    }
    fn can(&self, permission: &str) -> bool {
        self.superuser() || self.permissions.contains(permission)
    }
    fn require(&self, permission: &str) -> ApiResult<()> {
        if self.can(permission) { Ok(()) } else { Err(err(StatusCode::FORBIDDEN, format!("forbidden: {permission}"))) }
    }
}

/// The names of the global roles of a person, sorted.
pub async fn roles_of(db: &PgPool, user: Uuid) -> ApiResult<Vec<String>> {
    Ok(sqlx::query_scalar("SELECT r.name FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id WHERE ur.user_id = $1 ORDER BY r.name").bind(user).fetch_all(db).await?)
}

/// The effective permission names of a person: the union over their roles; the role `admin` has every one that exists. Sorted.
pub async fn permissions_of(db: &PgPool, user: Uuid) -> ApiResult<Vec<String>> {
    Ok(sqlx::query_scalar(
        "SELECT p.name FROM admin_permissions p
         WHERE EXISTS (SELECT 1 FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id WHERE ur.user_id = $1 AND r.name = 'admin')
            OR EXISTS (SELECT 1 FROM admin_user_roles ur JOIN admin_role_permissions rp ON rp.role_id = ur.role_id WHERE ur.user_id = $1 AND rp.permission_id = p.id)
         ORDER BY p.name",
    )
    .bind(user)
    .fetch_all(db)
    .await?)
}

async fn session_of(state: &AppState, headers: &HeaderMap) -> ApiResult<AdminMe> {
    let token = token_of(headers).ok_or_else(ApiError::unauthorized)?;
    let row: Option<(Uuid, Uuid)> = sqlx::query_as("SELECT id, user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()")
        .bind(token_hash(&token))
        .fetch_optional(&state.db)
        .await?;
    let (session_id, user_id) = row.ok_or_else(ApiError::unauthorized)?;
    let roles = roles_of(&state.db, user_id).await?;
    let permissions = permissions_of(&state.db, user_id).await?.into_iter().collect();
    Ok(AdminMe { user_id, session_id, token, roles, permissions })
}

/// A route that needs one permission.
pub(crate) async fn gate(state: &AppState, headers: &HeaderMap, permission: &str) -> ApiResult<AdminMe> {
    let me = session_of(state, headers).await?;
    me.require(permission)?;
    Ok(me)
}

// --- the shapes -------------------------------------------------------------------------------------------------------------------------------------
#[derive(sqlx::FromRow)]
struct UserRow {
    id: Uuid,
    email: String,
    name: String,
    email_verified: bool,
    created_at: DateTime<Utc>,
}
const USER_COLUMNS: &str = "id, email, name, email_verified, created_at";

fn admin_user(u: &UserRow) -> Value {
    json!({ "id": u.id, "email": u.email, "is_email_verified": u.email_verified, "profile": { "name": u.name, "avatar_url": null }, "created_at": u.created_at })
}

#[derive(sqlx::FromRow, Clone)]
struct RoleRow {
    id: Uuid,
    name: String,
}

/// The roles of the given people (or of everybody), by person.
async fn roles_by_user(db: &PgPool, user: Option<Uuid>) -> ApiResult<HashMap<Uuid, Vec<Value>>> {
    let rows: Vec<(Uuid, Uuid, String)> = sqlx::query_as(
        "SELECT ur.user_id, r.id, r.name FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id WHERE $1::uuid IS NULL OR ur.user_id = $1 ORDER BY r.name",
    )
    .bind(user)
    .fetch_all(db)
    .await?;
    let mut by: HashMap<Uuid, Vec<Value>> = HashMap::new();
    for (user, id, name) in rows {
        by.entry(user).or_default().push(json!({ "id": id, "name": name }));
    }
    Ok(by)
}

async fn user_detail(db: &PgPool, id: Uuid) -> ApiResult<Value> {
    let u: UserRow = sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users WHERE id = $1"))
        .bind(id)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| not_found("user", id))?;
    let mut roles = roles_by_user(db, Some(id)).await?;
    let mut v = admin_user(&u);
    v["roles"] = json!(roles.remove(&id).unwrap_or_default());
    Ok(v)
}

#[derive(sqlx::FromRow, Clone)]
struct PermissionRow {
    id: Uuid,
    name: String,
}

fn permission_view(p: &PermissionRow) -> Value {
    let (module, model, action) = parse_permission(&p.name).unwrap_or(("", "", ""));
    json!({ "id": p.id, "name": p.name, "module": module, "model": model, "action": action, "built_in": is_builtin(&p.name) })
}

async fn all_permissions(db: &PgPool) -> ApiResult<Vec<PermissionRow>> {
    Ok(sqlx::query_as("SELECT id, name FROM admin_permissions ORDER BY name").fetch_all(db).await?)
}
async fn all_roles(db: &PgPool) -> ApiResult<Vec<RoleRow>> {
    Ok(sqlx::query_as("SELECT id, name FROM admin_roles ORDER BY name").fetch_all(db).await?)
}
async fn role_permission_ids(db: &PgPool) -> ApiResult<HashMap<Uuid, Vec<Uuid>>> {
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as("SELECT role_id, permission_id FROM admin_role_permissions").fetch_all(db).await?;
    let mut by: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for (role, permission) in rows {
        by.entry(role).or_default().push(permission);
    }
    Ok(by)
}

async fn role_detail(db: &PgPool, role: &RoleRow) -> ApiResult<Value> {
    let perms: Vec<PermissionRow> = sqlx::query_as(
        "SELECT p.id, p.name FROM admin_role_permissions rp JOIN admin_permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 ORDER BY p.name",
    )
    .bind(role.id)
    .fetch_all(db)
    .await?;
    let users: i64 = sqlx::query_scalar("SELECT count(*) FROM admin_user_roles WHERE role_id = $1").bind(role.id).fetch_one(db).await?;
    Ok(json!({ "id": role.id, "name": role.name, "permissions": perms.iter().map(permission_view).collect::<Vec<_>>(), "user_count": users }))
}

#[derive(sqlx::FromRow)]
struct SessionRow {
    id: Uuid,
    user_id: Uuid,
    email: String,
    created_at: DateTime<Utc>,
    last_active: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    user_agent: String,
    ip: String,
}

fn session_view(s: &SessionRow) -> Value {
    json!({
        "id": s.id, "user_id": s.user_id, "user_email": s.email, "started_at": s.created_at, "last_active": s.last_active,
        "expires_at": s.expires_at, "device": device_label(&s.user_agent), "ip": s.ip,
    })
}

async fn session_list(db: &PgPool, user: Option<Uuid>) -> ApiResult<Json<Value>> {
    let rows: Vec<SessionRow> = sqlx::query_as(
        "SELECT s.id, s.user_id, u.email, s.created_at, s.last_active, s.expires_at, s.user_agent, s.ip FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.expires_at > now() AND ($1::uuid IS NULL OR s.user_id = $1) ORDER BY s.last_active DESC",
    )
    .bind(user)
    .fetch_all(db)
    .await?;
    Ok(list(rows.iter().map(session_view).collect()))
}

async fn identity(db: &PgPool, me: &AdminMe) -> ApiResult<Value> {
    let u: UserRow = sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users WHERE id = $1")).bind(me.user_id).fetch_one(db).await?;
    let mut permissions: Vec<&String> = me.permissions.iter().collect();
    permissions.sort();
    Ok(json!({ "user": admin_user(&u), "session_id": me.session_id, "roles": me.roles, "permissions": permissions }))
}

/// The permissions a person may hand out: a superuser all of them, anybody else only those they carry themselves.
async fn may_grant(db: &PgPool, me: &AdminMe, ids: &[Uuid]) -> ApiResult<bool> {
    if me.superuser() || ids.is_empty() {
        return Ok(true);
    }
    let names: Vec<String> = sqlx::query_scalar("SELECT name FROM admin_permissions WHERE id = ANY($1)").bind(ids).fetch_all(db).await?;
    Ok(names.len() == ids.iter().collect::<HashSet<_>>().len() && names.iter().all(|n| me.permissions.contains(n)))
}
async fn may_grant_roles(db: &PgPool, me: &AdminMe, roles: &[RoleRow]) -> ApiResult<bool> {
    if me.superuser() {
        return Ok(true);
    }
    if roles.iter().any(|r| r.name == "admin") {
        return Ok(false);
    }
    let by_role = role_permission_ids(db).await?;
    for r in roles {
        if !may_grant(db, me, by_role.get(&r.id).map(Vec::as_slice).unwrap_or_default()).await? {
            return Ok(false);
        }
    }
    Ok(true)
}

// --- session ---------------------------------------------------------------------------------------------------------------------------------------
#[derive(Deserialize)]
struct LoginInput {
    #[serde(default)]
    email: String,
    #[serde(default)]
    password: String,
}

/// Signs in and answers the token with the identity; the cookie of the cabinet is set too, so "Back to the app" keeps the person signed in.
async fn login(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<LoginInput>) -> ApiResult<Response> {
    let row: Option<(Uuid, String)> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE email = $1").bind(b.email.trim().to_lowercase()).fetch_optional(&state.db).await?;
    let wrong = || err(StatusCode::UNAUTHORIZED, "invalid email or password");
    let (user_id, hash) = row.ok_or_else(wrong)?;
    if !verify_password(&b.password, &hash) {
        return Err(wrong());
    }
    let (token, session_id) = open_session(&state.db, user_id, &Client::of(&headers)).await?;
    let me = AdminMe {
        user_id,
        session_id,
        token: token.clone(),
        roles: roles_of(&state.db, user_id).await?,
        permissions: permissions_of(&state.db, user_id).await?.into_iter().collect(),
    };
    let mut body = identity(&state.db, &me).await?;
    body["token"] = json!(token);
    let cookie = crate::routes::session_cookie(&state, &token, SESSION_DAYS * 86_400);
    Ok(([(header::SET_COOKIE, cookie)], Json(body)).into_response())
}

async fn me(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let me = session_of(&state, &headers).await?;
    Ok(Json(identity(&state.db, &me).await?))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let me = session_of(&state, &headers).await?;
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1").bind(token_hash(&me.token)).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn logout_all(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let me = session_of(&state, &headers).await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = $1").bind(me.user_id).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- the catalog --------------------------------------------------------------------------------------------------------------------------------------
/// All roles with their permission names and all permissions: for anybody who opens the admin (the role `admin` or any permission).
async fn access(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let me = session_of(&state, &headers).await?;
    if !me.superuser() && me.permissions.is_empty() {
        return Err(err(StatusCode::FORBIDDEN, "forbidden: no admin permission"));
    }
    let perms = all_permissions(&state.db).await?;
    let names: HashMap<Uuid, &str> = perms.iter().map(|p| (p.id, p.name.as_str())).collect();
    let by_role = role_permission_ids(&state.db).await?;
    let roles: Vec<Value> = all_roles(&state.db)
        .await?
        .iter()
        .map(|r| {
            let mut granted: Vec<&str> = by_role.get(&r.id).into_iter().flatten().filter_map(|id| names.get(id).copied()).collect();
            granted.sort_unstable();
            json!({ "id": r.id, "name": r.name, "superuser": r.name == "admin", "permissions": granted })
        })
        .collect();
    Ok(Json(json!({ "roles": roles, "permissions": perms.iter().map(permission_view).collect::<Vec<_>>() })))
}

// --- users ------------------------------------------------------------------------------------------------------------------------------------------
async fn users(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.users.list").await?;
    let rows: Vec<UserRow> = sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users ORDER BY created_at DESC")).fetch_all(&state.db).await?;
    let mut roles = roles_by_user(&state.db, None).await?;
    Ok(list(
        rows.iter()
            .map(|u| {
                let mut v = admin_user(u);
                v["roles"] = json!(roles.remove(&u.id).unwrap_or_default());
                v
            })
            .collect(),
    ))
}

async fn user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.users.list").await?;
    Ok(Json(user_detail(&state.db, id).await?))
}

#[derive(Deserialize, Default)]
struct Profile {
    name: Option<String>,
}

#[derive(Deserialize)]
struct NewUser {
    #[serde(default)]
    email: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    is_email_verified: bool,
    #[serde(default)]
    profile: Profile,
    #[serde(default)]
    role_ids: Vec<Uuid>,
}

async fn find_roles(db: &PgPool, ids: &[Uuid]) -> ApiResult<Vec<RoleRow>> {
    let all = all_roles(db).await?;
    ids.iter().map(|id| all.iter().find(|r| r.id == *id).cloned().ok_or_else(|| not_found("role", id))).collect()
}

async fn create_user(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<NewUser>) -> ApiResult<Response> {
    let me = gate(&state, &headers, "auth.users.create").await?;
    let email = check_email(&b.email).ok_or_else(|| err(StatusCode::BAD_REQUEST, "invalid email"))?;
    if b.password.chars().count() < 8 {
        return Err(err(StatusCode::BAD_REQUEST, "password must be at least 8 characters"));
    }
    let taken: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)").bind(&email).fetch_one(&state.db).await?;
    if taken {
        return Err(err(StatusCode::CONFLICT, format!("already exists: user {email}")));
    }
    let roles = find_roles(&state.db, &b.role_ids).await?;
    if !may_grant_roles(&state.db, &me, &roles).await? {
        return Err(err(StatusCode::FORBIDDEN, "forbidden: you cannot grant roles that carry permissions you do not have"));
    }
    if b.is_email_verified {
        me.require("auth.users.activate")?;
    }
    let name = b.profile.name.as_deref().map(str::trim).filter(|n| !n.is_empty()).map_or_else(|| email.split('@').next().unwrap_or_default().to_string(), str::to_string);
    let mut tx = state.db.begin().await?;
    let id: Uuid = sqlx::query_scalar("INSERT INTO users (email, name, password_hash, email_verified) VALUES ($1, $2, $3, $4) RETURNING id")
        .bind(&email)
        .bind(&name)
        .bind(hash_password(&b.password)?)
        .bind(b.is_email_verified)
        .fetch_one(&mut *tx)
        .await?;
    for r in &roles {
        sqlx::query("INSERT INTO admin_user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(id).bind(r.id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(user_detail(&state.db, id).await?)).into_response())
}

#[derive(Deserialize)]
struct UserPatch {
    email: Option<String>,
    password: Option<String>,
    is_email_verified: Option<bool>,
    profile: Option<Profile>,
}

async fn update_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, ApiJson(b): ApiJson<UserPatch>) -> ApiResult<Json<Value>> {
    let me = gate(&state, &headers, "auth.users.edit").await?;
    let user: UserRow = sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users WHERE id = $1"))
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| not_found("user", id))?;
    let mut tx = state.db.begin().await?;
    if let Some(raw) = &b.email {
        let email = check_email(raw).ok_or_else(|| err(StatusCode::BAD_REQUEST, "invalid email"))?;
        let other: Option<Uuid> = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(&email).fetch_optional(&mut *tx).await?;
        if other.is_some_and(|o| o != id) {
            return Err(err(StatusCode::CONFLICT, format!("already exists: user {email}")));
        }
        sqlx::query("UPDATE users SET email = $2 WHERE id = $1").bind(id).bind(&email).execute(&mut *tx).await?;
    }
    if let Some(password) = &b.password {
        if password.chars().count() < 8 {
            return Err(err(StatusCode::BAD_REQUEST, "password must be at least 8 characters"));
        }
        sqlx::query("UPDATE users SET password_hash = $2 WHERE id = $1").bind(id).bind(hash_password(password)?).execute(&mut *tx).await?;
        // a changed password ends every session of that person
        sqlx::query("DELETE FROM sessions WHERE user_id = $1").bind(id).execute(&mut *tx).await?;
    }
    if let Some(verified) = b.is_email_verified {
        if verified != user.email_verified {
            me.require("auth.users.activate")?;
        }
        sqlx::query("UPDATE users SET email_verified = $2 WHERE id = $1").bind(id).bind(verified).execute(&mut *tx).await?;
    }
    if let Some(name) = b.profile.and_then(|p| p.name).map(|n| n.trim().to_string()).filter(|n| !n.is_empty()) {
        sqlx::query("UPDATE users SET name = $2 WHERE id = $1").bind(id).bind(name).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(Json(user_detail(&state.db, id).await?))
}

async fn delete_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    let me = gate(&state, &headers, "auth.users.remove").await?;
    if id == me.user_id {
        return Err(err(StatusCode::BAD_REQUEST, "you cannot delete your own account"));
    }
    let done = sqlx::query("DELETE FROM users WHERE id = $1").bind(id).execute(&state.db).await?;
    if done.rows_affected() == 0 {
        return Err(not_found("user", id));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Ids {
    #[serde(default)]
    ids: Vec<Uuid>,
}

async fn set_user_roles(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, ApiJson(b): ApiJson<Ids>) -> ApiResult<Json<Value>> {
    let me = gate(&state, &headers, "auth.users.edit").await?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)").bind(id).fetch_one(&state.db).await?;
    if !exists {
        return Err(not_found("user", id));
    }
    let picked = find_roles(&state.db, &b.ids).await?;
    let current: Vec<RoleRow> =
        sqlx::query_as("SELECT r.id, r.name FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id WHERE ur.user_id = $1").bind(id).fetch_all(&state.db).await?;
    // only the roles that change (given or taken away) are checked
    let changed: Vec<RoleRow> = picked
        .iter()
        .filter(|p| !current.iter().any(|c| c.id == p.id))
        .chain(current.iter().filter(|c| !picked.iter().any(|p| p.id == c.id)))
        .cloned()
        .collect();
    if !may_grant_roles(&state.db, &me, &changed).await? {
        return Err(err(StatusCode::FORBIDDEN, "forbidden: you cannot grant roles that carry permissions you do not have"));
    }
    // locking yourself out of the admin is never intended
    if id == me.user_id && me.superuser() && !picked.iter().any(|r| r.name == "admin") {
        return Err(err(StatusCode::BAD_REQUEST, "you cannot remove the `admin` role from yourself"));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM admin_user_roles WHERE user_id = $1").bind(id).execute(&mut *tx).await?;
    for r in &picked {
        sqlx::query("INSERT INTO admin_user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(id).bind(r.id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(Json(user_detail(&state.db, id).await?))
}

async fn user_sessions(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.sessions.list").await?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)").bind(id).fetch_one(&state.db).await?;
    if !exists {
        return Err(not_found("user", id));
    }
    session_list(&state.db, Some(id)).await
}

// --- roles ------------------------------------------------------------------------------------------------------------------------------------------
async fn roles(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.roles.list").await?;
    let mut out = Vec::new();
    for r in all_roles(&state.db).await? {
        out.push(role_detail(&state.db, &r).await?);
    }
    Ok(list(out))
}

async fn find_role(db: &PgPool, id: Uuid) -> ApiResult<RoleRow> {
    sqlx::query_as("SELECT id, name FROM admin_roles WHERE id = $1").bind(id).fetch_optional(db).await?.ok_or_else(|| not_found("role", id))
}

async fn role(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.roles.list").await?;
    Ok(Json(role_detail(&state.db, &find_role(&state.db, id).await?).await?))
}

#[derive(Deserialize)]
struct NameInput {
    #[serde(default)]
    name: String,
}

async fn create_role(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<NameInput>) -> ApiResult<Response> {
    gate(&state, &headers, "auth.roles.create").await?;
    let name = check_role_name(&b.name).ok_or_else(|| err(StatusCode::BAD_REQUEST, ROLE_NAME_ERROR))?;
    let id: Option<Uuid> = sqlx::query_scalar("INSERT INTO admin_roles (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id").bind(&name).fetch_optional(&state.db).await?;
    let id = id.ok_or_else(|| err(StatusCode::CONFLICT, format!("already exists: role {name}")))?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "name": name }))).into_response())
}

async fn rename_role(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, ApiJson(b): ApiJson<NameInput>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.roles.edit").await?;
    let name = check_role_name(&b.name).ok_or_else(|| err(StatusCode::BAD_REQUEST, ROLE_NAME_ERROR))?;
    let role = find_role(&state.db, id).await?;
    if role.name == "admin" && name != role.name {
        return Err(err(StatusCode::BAD_REQUEST, "the `admin` role cannot be renamed"));
    }
    let other: Option<Uuid> = sqlx::query_scalar("SELECT id FROM admin_roles WHERE name = $1").bind(&name).fetch_optional(&state.db).await?;
    if other.is_some_and(|o| o != id) {
        return Err(err(StatusCode::CONFLICT, format!("already exists: role {name}")));
    }
    sqlx::query("UPDATE admin_roles SET name = $2 WHERE id = $1").bind(id).bind(&name).execute(&state.db).await?;
    Ok(Json(json!({ "id": id, "name": name })))
}

async fn delete_role(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    gate(&state, &headers, "auth.roles.remove").await?;
    if find_role(&state.db, id).await?.name == "admin" {
        return Err(err(StatusCode::BAD_REQUEST, "the `admin` role cannot be deleted"));
    }
    sqlx::query("DELETE FROM admin_roles WHERE id = $1").bind(id).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn set_role_permissions(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, ApiJson(b): ApiJson<Ids>) -> ApiResult<StatusCode> {
    let me = gate(&state, &headers, "auth.roles.edit").await?;
    find_role(&state.db, id).await?;
    let known: HashSet<Uuid> = all_permissions(&state.db).await?.iter().map(|p| p.id).collect();
    if let Some(missing) = b.ids.iter().find(|p| !known.contains(p)) {
        return Err(not_found("permission", missing));
    }
    let before: Vec<Uuid> = role_permission_ids(&state.db).await?.remove(&id).unwrap_or_default();
    let now: HashSet<Uuid> = b.ids.iter().copied().collect();
    let changed: Vec<Uuid> = now.iter().filter(|x| !before.contains(x)).chain(before.iter().filter(|x| !now.contains(x))).copied().collect();
    if !may_grant(&state.db, &me, &changed).await? {
        return Err(err(StatusCode::FORBIDDEN, "forbidden: you cannot grant permissions you do not have"));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM admin_role_permissions WHERE role_id = $1").bind(id).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO admin_role_permissions (role_id, permission_id) SELECT $1, unnest($2::uuid[])").bind(id).bind(now.into_iter().collect::<Vec<_>>()).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- permissions ------------------------------------------------------------------------------------------------------------------------------------
#[derive(Deserialize)]
struct PermissionInput {
    module: Option<String>,
    model: Option<String>,
    action: Option<String>,
    name: Option<String>,
}

/// The name from `{ module, model, action }` or `{ name }`; None when it is not `module.model.action`.
fn name_from(b: &PermissionInput) -> Option<String> {
    let raw = b.name.clone().unwrap_or_else(|| format!("{}.{}.{}", b.module.as_deref().unwrap_or(""), b.model.as_deref().unwrap_or(""), b.action.as_deref().unwrap_or("")));
    let name = raw.trim().to_lowercase();
    parse_permission(&name).is_some().then_some(name)
}

async fn with_roles(db: &PgPool, p: &PermissionRow) -> ApiResult<Value> {
    let roles: Vec<String> = sqlx::query_scalar("SELECT r.name FROM admin_role_permissions rp JOIN admin_roles r ON r.id = rp.role_id WHERE rp.permission_id = $1 ORDER BY r.name")
        .bind(p.id)
        .fetch_all(db)
        .await?;
    let mut v = permission_view(p);
    v["roles"] = json!(roles);
    Ok(v)
}

async fn find_permission(db: &PgPool, id: Uuid) -> ApiResult<PermissionRow> {
    sqlx::query_as("SELECT id, name FROM admin_permissions WHERE id = $1").bind(id).fetch_optional(db).await?.ok_or_else(|| not_found("permission", id))
}

async fn permissions(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.permissions.list").await?;
    let mut out = Vec::new();
    for p in all_permissions(&state.db).await? {
        out.push(with_roles(&state.db, &p).await?);
    }
    Ok(list(out))
}

async fn permission(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.permissions.list").await?;
    Ok(Json(with_roles(&state.db, &find_permission(&state.db, id).await?).await?))
}

async fn create_permission(State(state): State<AppState>, headers: HeaderMap, ApiJson(b): ApiJson<PermissionInput>) -> ApiResult<Response> {
    gate(&state, &headers, "auth.permissions.create").await?;
    let name = name_from(&b).ok_or_else(|| err(StatusCode::BAD_REQUEST, PERMISSION_ERROR))?;
    let id: Option<Uuid> = sqlx::query_scalar("INSERT INTO admin_permissions (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id").bind(&name).fetch_optional(&state.db).await?;
    let id = id.ok_or_else(|| err(StatusCode::CONFLICT, format!("already exists: permission {name}")))?;
    Ok((StatusCode::CREATED, Json(permission_view(&PermissionRow { id, name }))).into_response())
}

async fn rename_permission(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, ApiJson(b): ApiJson<PermissionInput>) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.permissions.edit").await?;
    let name = name_from(&b).ok_or_else(|| err(StatusCode::BAD_REQUEST, PERMISSION_ERROR))?;
    let was = find_permission(&state.db, id).await?;
    if is_builtin(&was.name) {
        return Err(err(StatusCode::BAD_REQUEST, "a built-in permission cannot be renamed"));
    }
    let other: Option<Uuid> = sqlx::query_scalar("SELECT id FROM admin_permissions WHERE name = $1").bind(&name).fetch_optional(&state.db).await?;
    if other.is_some_and(|o| o != id) {
        return Err(err(StatusCode::CONFLICT, format!("already exists: permission {name}")));
    }
    sqlx::query("UPDATE admin_permissions SET name = $2 WHERE id = $1").bind(id).bind(&name).execute(&state.db).await?;
    Ok(Json(permission_view(&PermissionRow { id, name })))
}

async fn delete_permission(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    gate(&state, &headers, "auth.permissions.remove").await?;
    if is_builtin(&find_permission(&state.db, id).await?.name) {
        return Err(err(StatusCode::BAD_REQUEST, "a built-in permission cannot be deleted"));
    }
    sqlx::query("DELETE FROM admin_permissions WHERE id = $1").bind(id).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- sessions and tasks -----------------------------------------------------------------------------------------------------------------------------
async fn sessions(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "auth.sessions.list").await?;
    session_list(&state.db, None).await
}

async fn delete_session(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    gate(&state, &headers, "auth.sessions.remove").await?;
    let done = sqlx::query("DELETE FROM sessions WHERE id = $1").bind(id).execute(&state.db).await?;
    if done.rows_affected() == 0 {
        return Err(not_found("session", id));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// System tasks (and their handlers and actions) do not exist in AnvilCRM yet: the page shows empty lists.
async fn tasks(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "system.tasks.list").await?;
    Ok(list(Vec::<Value>::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_names() {
        assert_eq!(parse_permission("auth.users.list"), Some(("auth", "users", "list")));
        assert!(parse_permission("auth.users").is_none());
        assert!(parse_permission("Auth.users.list").is_none());
        assert!(parse_permission("auth.users.list.more").is_none());
        assert!(parse_permission("1auth.users.list").is_none());
        assert!(BUILTIN.iter().all(|p| parse_permission(p).is_some()));
    }
}
