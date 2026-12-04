//! The routes of `/api/admin`: the HTTP contract of the Hono prototype (`packages/jsr/admin/server/api.ts`): the same paths, bodies, statuses and `{ "error" }` texts.
//! Lists answer `{ total, items }`; everything but `/login` needs a token; every management route needs ONE permission `module.model.action` (the `admin` role passes all).
use crate::{
    auth::{self, device_label, Admin},
    catalog::{self, names as P},
    error::{ApiError, ApiResult},
    hooks,
    store::{self, iso, NewUser, PermRow, RoleRow, SessionRow, UserPatch, UserRow},
    tasks,
};
use axum::{
    body::Bytes,
    extract::{FromRequest, Path, Query, Request, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json,
};
use loco_rs::{app::AppContext, controller::Routes, hash};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;

/// The body of a request as a JSON object; a missing or broken body is `{}` (the validation answers 400 with its own text).
pub struct Body(pub Value);

impl FromRequest<AppContext> for Body {
    type Rejection = ApiError;
    async fn from_request(req: Request, state: &AppContext) -> Result<Self, ApiError> {
        let bytes = Bytes::from_request(req, state).await.map_err(|_| ApiError::bad("unreadable body"))?;
        let v: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Ok(Body(if v.is_object() { v } else { json!({}) }))
    }
}

fn s<'a>(b: &'a Value, k: &str) -> Option<&'a str> {
    b.get(k).and_then(Value::as_str)
}

fn list_of(items: Vec<Value>) -> Response {
    Json(json!({ "total": items.len(), "items": items })).into_response()
}
fn ok(v: Value) -> Response {
    Json(v).into_response()
}
fn created(v: Value) -> Response {
    (StatusCode::CREATED, Json(v)).into_response()
}
fn no_content() -> Response {
    StatusCode::NO_CONTENT.into_response()
}

// --- the checks of packages/auth ------------------------------------------------------------------------------------------------------------
fn check_email(email: &str) -> Option<String> {
    let e = email.trim().to_lowercase();
    (e.contains('@') && e.chars().count() >= 3).then_some(e)
}
fn check_name(name: &str) -> Option<String> {
    let n = name.trim();
    (!n.is_empty() && n.chars().count() <= 64 && !n.chars().any(char::is_whitespace)).then(|| n.to_string())
}
fn name_error(what: &str) -> String {
    format!("{what} name must be 1–64 chars without spaces (e.g. `shop-admin`)")
}
const MIN_PASSWORD: usize = 8;

fn id_of(id: &str) -> Option<i64> {
    id.parse::<i64>().ok()
}

// --- shapes ----------------------------------------------------------------------------------------------------------------------------------
fn admin_user(u: &UserRow) -> Value {
    // a service whose users have no picture still shows the ones of the cast (local and staging only)
    let avatar = u.avatar.clone().or_else(|| if crate::demo::seed_allowed() { ::seed::CAST.iter().find(|p| ::seed::email_of(p.slug) == u.email).and_then(|p| ::seed::avatar_data_url(p.slug)) } else { None });
    json!({ "id": u.pid.to_string(), "email": u.email, "is_email_verified": u.email_verified_at.is_some(), "profile": { "name": u.name, "avatar_url": avatar }, "created_at": iso(u.created_at) })
}
fn role_ref(r: &RoleRow) -> Value {
    json!({ "id": r.id.to_string(), "name": r.name })
}
fn permission_view(p: &PermRow) -> Value {
    let (module, model, action) = catalog::parse_permission(&p.name).unwrap_or_default();
    json!({ "id": p.id.to_string(), "name": p.name, "module": module, "model": model, "action": action, "built_in": catalog::is_builtin(&p.name) })
}
fn identity(a: &Admin) -> Value {
    json!({ "user": admin_user(&a.user), "session_id": a.session_id.map(|s| s.to_string()).unwrap_or_default(), "roles": a.roles, "permissions": a.permissions })
}
fn user_detail(u: &UserRow, roles: &[RoleRow]) -> Value {
    let mine = u.roles();
    let mut own: Vec<&RoleRow> = roles.iter().filter(|r| mine.contains(&r.name)).collect();
    own.sort_by(|a, b| a.name.cmp(&b.name));
    let mut v = admin_user(u);
    v["roles"] = Value::Array(own.into_iter().map(role_ref).collect());
    v
}
fn session_view(x: &SessionRow) -> Value {
    json!({ "id": x.id.to_string(), "user_id": x.user_pid.to_string(), "user_email": x.user_email, "started_at": iso(x.created_at), "last_active": iso(x.last_active), "expires_at": iso(x.expires_at), "device": x.device, "ip": x.ip })
}

struct Access {
    roles: Vec<RoleRow>,
    perms: Vec<PermRow>,
    /// role id -> permission ids
    grants: HashMap<i64, Vec<i64>>,
}

impl Access {
    async fn load(ctx: &AppContext) -> ApiResult<Self> {
        Ok(Self { roles: store::roles(&ctx.db).await?, perms: store::permissions(&ctx.db).await?, grants: store::role_permission_ids(&ctx.db).await? })
    }
    fn perm_names_of(&self, role: &RoleRow) -> Vec<String> {
        let ids = self.grants.get(&role.id).cloned().unwrap_or_default();
        let mut v: Vec<String> = self.perms.iter().filter(|p| ids.contains(&p.id)).map(|p| p.name.clone()).collect();
        v.sort();
        v
    }
    fn role_detail(&self, r: &RoleRow, user_count: i64) -> Value {
        let ids = self.grants.get(&r.id).cloned().unwrap_or_default();
        let mut ps: Vec<&PermRow> = self.perms.iter().filter(|p| ids.contains(&p.id)).collect();
        ps.sort_by(|a, b| a.name.cmp(&b.name));
        json!({ "id": r.id.to_string(), "name": r.name, "permissions": ps.into_iter().map(permission_view).collect::<Vec<_>>(), "user_count": user_count })
    }
    fn roles_of_permission(&self, p: &PermRow) -> Vec<String> {
        let mut v: Vec<String> = self.roles.iter().filter(|r| self.grants.get(&r.id).is_some_and(|ids| ids.contains(&p.id))).map(|r| r.name.clone()).collect();
        v.sort();
        v
    }
    /// The permissions a person may hand out: a superuser all of them, anybody else only those he carries himself (no climbing up through a role).
    fn may_grant(&self, me: &Admin, ids: &[i64]) -> bool {
        me.is_superuser() || ids.iter().all(|id| self.perms.iter().find(|p| p.id == *id).is_some_and(|p| me.can(&p.name)))
    }
    fn may_grant_roles(&self, me: &Admin, roles: &[&RoleRow]) -> bool {
        me.is_superuser() || (!roles.iter().any(|r| r.name == catalog::ADMIN_ROLE) && roles.iter().all(|r| self.may_grant(me, self.grants.get(&r.id).map_or(&[], Vec::as_slice))))
    }
}

// --- session ---------------------------------------------------------------------------------------------------------------------------------
fn client_ip(h: &HeaderMap) -> String {
    h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(|v| v.trim().to_string()).unwrap_or_default()
}

async fn login(State(ctx): State<AppContext>, headers: HeaderMap, Body(b): Body) -> ApiResult {
    let email = s(&b, "email").unwrap_or("").trim().to_lowercase();
    let password = s(&b, "password").unwrap_or("");
    let user = store::user_by_email(&ctx.db, &email).await?;
    let Some(user) = user.filter(|u| hash::verify_password(password, &u.password)) else {
        return Err(ApiError::new(401, "invalid email or password"));
    };
    if user.email_verified_at.is_none() {
        return Err(ApiError::new(403, "email is not confirmed"));
    }
    let device = headers.get("x-lab-device").and_then(|v| v.to_str().ok()).map(str::to_string).unwrap_or_else(|| device_label(headers.get("user-agent").and_then(|v| v.to_str().ok()).unwrap_or("")));
    let (token, _) = auth::open_session(&ctx, &user, &device, &client_ip(&headers)).await?;
    let me = auth::identify(&ctx, &token).await?.ok_or_else(ApiError::unauthorized)?;
    let mut v = identity(&me);
    v["token"] = Value::String(token);
    Ok(ok(v))
}

async fn me(admin: Admin) -> ApiResult {
    Ok(ok(identity(&admin)))
}

async fn logout(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    if let Some(sid) = admin.session_id {
        store::delete_session(&ctx.db, sid).await?;
    }
    Ok(no_content())
}

async fn logout_all(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    store::delete_sessions_of_user(&ctx.db, admin.user.id).await?;
    store::invalidate_tokens(&ctx.db, admin.user.id).await?; // the tokens of the cabinet end too
    Ok(no_content())
}

// --- users -----------------------------------------------------------------------------------------------------------------------------------
async fn users_list(State(ctx): State<AppContext>, admin: Admin, Query(q): Query<HashMap<String, String>>) -> ApiResult {
    admin.require(P::USERS_LIST)?;
    let limit = q.get("limit").and_then(|v| v.parse::<u64>().ok()).filter(|l| *l > 0);
    let offset = q.get("offset").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let (total, rows) = store::users(&ctx.db, q.get("q").map_or("", String::as_str), limit, offset).await?;
    let roles = store::roles(&ctx.db).await?;
    Ok(ok(json!({ "total": total, "items": rows.iter().map(|u| user_detail(u, &roles)).collect::<Vec<_>>() })))
}

async fn user_get(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::USERS_LIST)?;
    let u = find_user(&ctx, &id).await?;
    Ok(ok(user_detail(&u, &store::roles(&ctx.db).await?)))
}

async fn find_user(ctx: &AppContext, id: &str) -> ApiResult<UserRow> {
    let Ok(pid) = Uuid::parse_str(id) else { return Err(ApiError::not_found("user", id)) };
    store::user_by_pid(&ctx.db, pid).await?.ok_or_else(|| ApiError::not_found("user", id))
}

fn hash_password(p: &str) -> ApiResult<String> {
    hash::hash_password(p).map_err(|e| {
        tracing::error!(error = %e, "admin: could not hash a password");
        ApiError::new(500, "internal error")
    })
}

async fn user_create(State(ctx): State<AppContext>, admin: Admin, Body(b): Body) -> ApiResult {
    admin.require(P::USERS_CREATE)?;
    let email = check_email(s(&b, "email").unwrap_or("")).ok_or_else(|| ApiError::bad("invalid email"))?;
    let password = s(&b, "password").unwrap_or("");
    if password.chars().count() < MIN_PASSWORD {
        return Err(ApiError::bad("password must be at least 8 characters"));
    }
    if store::user_by_email(&ctx.db, &email).await?.is_some() {
        return Err(ApiError::exists("user", &email));
    }
    let access = Access::load(&ctx).await?;
    let mut picked: Vec<&RoleRow> = Vec::new();
    for id in b.get("role_ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        picked.push(id_of(id).and_then(|i| access.roles.iter().find(|r| r.id == i)).ok_or_else(|| ApiError::not_found("role", id))?);
    }
    if !access.may_grant_roles(&admin, &picked) {
        return Err(ApiError::new(403, "forbidden: you cannot grant roles that carry permissions you do not have"));
    }
    let verified = b.get("is_email_verified").and_then(Value::as_bool).unwrap_or(false);
    if verified {
        admin.require(P::USERS_ACTIVATE)?;
    }
    let name = b.get("profile").and_then(|p| s(p, "name")).map(str::trim).filter(|n| !n.is_empty()).map_or_else(|| email.split('@').next().unwrap_or("").to_string(), str::to_string);
    let hashed = hash_password(password)?;
    let roles: Vec<String> = picked.iter().map(|r| r.name.clone()).collect();
    let user = store::insert_user(&ctx.db, NewUser { email: &email, name: &name, password_hash: &hashed, verified, roles }).await?;
    hooks::user_created(&ctx, &user).await;
    Ok(created(user_detail(&user, &access.roles)))
}

async fn user_update(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::USERS_EDIT)?;
    let user = find_user(&ctx, &id).await?;
    let mut patch = UserPatch::default();
    if let Some(e) = b.get("email") {
        let email = check_email(e.as_str().unwrap_or("")).ok_or_else(|| ApiError::bad("invalid email"))?;
        if store::user_by_email(&ctx.db, &email).await?.is_some_and(|o| o.id != user.id) {
            return Err(ApiError::exists("user", &email));
        }
        patch.email = Some(email);
    }
    if let Some(p) = b.get("password") {
        let p = p.as_str().unwrap_or("");
        if p.chars().count() < MIN_PASSWORD {
            return Err(ApiError::bad("password must be at least 8 characters"));
        }
        patch.password_hash = Some(hash_password(p)?);
    }
    if let Some(v) = b.get("is_email_verified").and_then(Value::as_bool) {
        if v != user.email_verified_at.is_some() {
            admin.require(P::USERS_ACTIVATE)?;
        }
        patch.verified = Some(v);
    }
    if let Some(n) = b.get("profile").and_then(|p| s(p, "name")).map(str::trim).filter(|n| !n.is_empty()) {
        patch.name = Some(n.to_string());
    }
    let changed_password = patch.password_hash.is_some();
    let done = store::patch_user(&ctx.db, user.pid, patch).await?.ok_or_else(|| ApiError::not_found("user", &id))?;
    if changed_password {
        store::delete_sessions_of_user(&ctx.db, user.id).await?; // a changed password ends every session of that user
    }
    Ok(ok(user_detail(&done, &store::roles(&ctx.db).await?)))
}

async fn user_delete(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::USERS_REMOVE)?;
    let user = find_user(&ctx, &id).await?;
    if user.id == admin.user.id {
        return Err(ApiError::bad("you cannot delete your own account"));
    }
    store::delete_user(&ctx.db, user.pid).await?;
    Ok(no_content())
}

async fn user_roles(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::USERS_EDIT)?;
    let target = find_user(&ctx, &id).await?;
    let access = Access::load(&ctx).await?;
    let mut picked: Vec<&RoleRow> = Vec::new();
    for rid in b.get("ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        picked.push(id_of(rid).and_then(|i| access.roles.iter().find(|r| r.id == i)).ok_or_else(|| ApiError::not_found("role", rid))?);
    }
    // only the roles that change (given or taken away) are checked: a role the person already carries and you cannot grant stays as it is
    let mine = target.roles();
    let changed: Vec<&RoleRow> = picked
        .iter()
        .copied()
        .filter(|x| !mine.contains(&x.name))
        .chain(access.roles.iter().filter(|x| mine.contains(&x.name) && !picked.iter().any(|p| p.id == x.id)))
        .collect();
    if !access.may_grant_roles(&admin, &changed) {
        return Err(ApiError::new(403, "forbidden: you cannot grant roles that carry permissions you do not have"));
    }
    // locking yourself out of the admin is never intended
    if target.id == admin.user.id && admin.is_superuser() && !picked.iter().any(|x| x.name == catalog::ADMIN_ROLE) {
        return Err(ApiError::bad("you cannot remove the `admin` role from yourself"));
    }
    let names: Vec<String> = picked.iter().map(|r| r.name.clone()).collect();
    let done = store::patch_user(&ctx.db, target.pid, UserPatch { roles: Some(names), ..Default::default() }).await?.ok_or_else(|| ApiError::not_found("user", &id))?;
    Ok(ok(user_detail(&done, &access.roles)))
}

async fn user_sessions(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::SESSIONS_LIST)?;
    let user = find_user(&ctx, &id).await?;
    Ok(list_of(store::sessions(&ctx.db, Some(user.pid)).await?.iter().map(session_view).collect()))
}

// --- roles -----------------------------------------------------------------------------------------------------------------------------------
async fn roles_list(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    admin.require(P::ROLES_LIST)?;
    let access = Access::load(&ctx).await?;
    let mut items = Vec::new();
    for r in &access.roles {
        items.push(access.role_detail(r, store::user_count_of_role(&ctx.db, &r.name).await?));
    }
    Ok(list_of(items))
}

async fn role_get(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::ROLES_LIST)?;
    let access = Access::load(&ctx).await?;
    let role = id_of(&id).and_then(|i| access.roles.iter().find(|r| r.id == i)).ok_or_else(|| ApiError::not_found("role", &id))?;
    Ok(ok(access.role_detail(role, store::user_count_of_role(&ctx.db, &role.name).await?)))
}

async fn role_create(State(ctx): State<AppContext>, admin: Admin, Body(b): Body) -> ApiResult {
    admin.require(P::ROLES_CREATE)?;
    let name = check_name(s(&b, "name").unwrap_or("")).ok_or_else(|| ApiError::bad(name_error("role")))?;
    if store::roles(&ctx.db).await?.iter().any(|r| r.name == name) {
        return Err(ApiError::exists("role", &name));
    }
    Ok(created(role_ref(&store::insert_role(&ctx.db, &name).await?)))
}

async fn role_update(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::ROLES_EDIT)?;
    let name = check_name(s(&b, "name").unwrap_or("")).ok_or_else(|| ApiError::bad(name_error("role")))?;
    let roles = store::roles(&ctx.db).await?;
    let role = id_of(&id).and_then(|i| roles.iter().find(|r| r.id == i)).ok_or_else(|| ApiError::not_found("role", &id))?;
    if role.name == catalog::ADMIN_ROLE && name != role.name {
        return Err(ApiError::bad("the `admin` role cannot be renamed"));
    }
    if roles.iter().any(|r| r.name == name && r.id != role.id) {
        return Err(ApiError::exists("role", &name));
    }
    Ok(ok(role_ref(&store::rename_role(&ctx.db, role.id, &role.name, &name).await?)))
}

async fn role_delete(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::ROLES_REMOVE)?;
    let role = match id_of(&id) {
        Some(i) => store::role(&ctx.db, i).await?,
        None => None,
    }
    .ok_or_else(|| ApiError::not_found("role", &id))?;
    if role.name == catalog::ADMIN_ROLE {
        return Err(ApiError::bad("the `admin` role cannot be deleted"));
    }
    store::delete_role(&ctx.db, role.id, &role.name).await?;
    Ok(no_content())
}

async fn role_permissions(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::ROLES_EDIT)?;
    let access = Access::load(&ctx).await?;
    let role = id_of(&id).and_then(|i| access.roles.iter().find(|r| r.id == i)).ok_or_else(|| ApiError::not_found("role", &id))?;
    let mut ids: Vec<i64> = Vec::new();
    for pid in b.get("ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let i = id_of(pid).filter(|i| access.perms.iter().any(|p| p.id == *i)).ok_or_else(|| ApiError::not_found("permission", pid))?;
        if !ids.contains(&i) {
            ids.push(i);
        }
    }
    let before = access.grants.get(&role.id).cloned().unwrap_or_default();
    let changed: Vec<i64> = ids.iter().copied().filter(|x| !before.contains(x)).chain(before.iter().copied().filter(|x| !ids.contains(x))).collect(); // given or taken away
    if !access.may_grant(&admin, &changed) {
        return Err(ApiError::new(403, "forbidden: you cannot grant permissions you do not have"));
    }
    store::set_role_permissions(&ctx.db, role.id, &ids).await?;
    Ok(no_content())
}

// --- permissions -----------------------------------------------------------------------------------------------------------------------------
const PERMISSION_ERROR: &str = "a permission is `module.model.action`: three parts of lowercase letters, digits and dashes (e.g. `auth.users.list`)";

/// The name of a permission from a body: `{ module, model, action }` or `{ name: 'module.model.action' }`; `None` when it is not a valid one.
fn name_from(b: &Value) -> Option<String> {
    let raw = match s(b, "name") {
        Some(n) => n.to_string(),
        None => catalog::permission_name(s(b, "module").unwrap_or(""), s(b, "model").unwrap_or(""), s(b, "action").unwrap_or("")),
    };
    let name = raw.trim().to_lowercase();
    catalog::is_valid_permission(&name).then_some(name)
}

async fn permissions_list(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    admin.require(P::PERMISSIONS_LIST)?;
    let access = Access::load(&ctx).await?;
    Ok(list_of(access.perms.iter().map(|p| with_roles(permission_view(p), access.roles_of_permission(p))).collect()))
}

fn with_roles(mut v: Value, roles: Vec<String>) -> Value {
    v["roles"] = json!(roles);
    v
}

async fn permission_get(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::PERMISSIONS_LIST)?;
    let access = Access::load(&ctx).await?;
    let p = id_of(&id).and_then(|i| access.perms.iter().find(|p| p.id == i)).ok_or_else(|| ApiError::not_found("permission", &id))?;
    Ok(ok(with_roles(permission_view(p), access.roles_of_permission(p))))
}

async fn permission_create(State(ctx): State<AppContext>, admin: Admin, Body(b): Body) -> ApiResult {
    admin.require(P::PERMISSIONS_CREATE)?;
    let name = name_from(&b).ok_or_else(|| ApiError::bad(PERMISSION_ERROR))?;
    if store::permissions(&ctx.db).await?.iter().any(|p| p.name == name) {
        return Err(ApiError::exists("permission", &name));
    }
    Ok(created(permission_view(&store::insert_permission(&ctx.db, &name).await?)))
}

async fn permission_update(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::PERMISSIONS_EDIT)?;
    let name = name_from(&b).ok_or_else(|| ApiError::bad(PERMISSION_ERROR))?;
    let all = store::permissions(&ctx.db).await?;
    let was = id_of(&id).and_then(|i| all.iter().find(|p| p.id == i)).ok_or_else(|| ApiError::not_found("permission", &id))?;
    if catalog::is_builtin(&was.name) {
        return Err(ApiError::bad("a built-in permission cannot be renamed"));
    }
    if all.iter().any(|p| p.name == name && p.id != was.id) {
        return Err(ApiError::exists("permission", &name));
    }
    Ok(ok(permission_view(&store::rename_permission(&ctx.db, was.id, &name).await?)))
}

async fn permission_delete(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::PERMISSIONS_REMOVE)?;
    let p = match id_of(&id) {
        Some(i) => store::permission(&ctx.db, i).await?,
        None => None,
    }
    .ok_or_else(|| ApiError::not_found("permission", &id))?;
    if catalog::is_builtin(&p.name) {
        return Err(ApiError::bad("a built-in permission cannot be deleted"));
    }
    store::delete_permission(&ctx.db, p.id).await?;
    Ok(no_content())
}

/// What an interface needs to draw the pickers and to work out what a person may do: ALL roles with their permission names and ALL permissions. For anybody who
/// opens the admin (the `admin` role or any permission); the lists of the Roles and Permissions pages stay behind their own permissions.
async fn access(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    if !admin.can_manage() {
        return Err(ApiError::new(403, "forbidden: no admin permission"));
    }
    let a = Access::load(&ctx).await?;
    let roles: Vec<Value> = a.roles.iter().map(|r| json!({ "id": r.id.to_string(), "name": r.name, "superuser": r.name == catalog::ADMIN_ROLE, "permissions": a.perm_names_of(r) })).collect();
    Ok(ok(json!({ "roles": roles, "permissions": a.perms.iter().map(permission_view).collect::<Vec<_>>() })))
}

// --- sessions --------------------------------------------------------------------------------------------------------------------------------
async fn sessions_list(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    admin.require(P::SESSIONS_LIST)?;
    Ok(list_of(store::sessions(&ctx.db, None).await?.iter().map(session_view).collect()))
}

async fn session_delete(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::SESSIONS_REMOVE)?;
    let sid = Uuid::parse_str(&id).map_err(|_| ApiError::not_found("session", &id))?;
    if store::session(&ctx.db, sid).await?.is_none() {
        return Err(ApiError::not_found("session", &id));
    }
    store::delete_session(&ctx.db, sid).await?;
    Ok(no_content())
}

// --- system tasks ----------------------------------------------------------------------------------------------------------------------------
async fn tasks_list(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    admin.require(P::TASKS_LIST)?;
    tasks::start_scheduler(ctx.clone());
    Ok(list_of(tasks::list(&ctx.db).await?.iter().map(tasks::TaskRow::json).collect()))
}
async fn task_create(State(ctx): State<AppContext>, admin: Admin, Body(b): Body) -> ApiResult {
    admin.require(P::TASKS_CREATE)?;
    tasks::start_scheduler(ctx.clone());
    Ok(created(tasks::create(&ctx.db, &b).await?.json()))
}
async fn task_handlers(admin: Admin) -> ApiResult {
    admin.require(P::TASKS_LIST)?;
    Ok(list_of(tasks::handlers_json()))
}
async fn task_actions(State(ctx): State<AppContext>, admin: Admin) -> ApiResult {
    admin.require(P::TASKS_LIST)?;
    Ok(list_of(tasks::actions_json(&ctx.db).await?))
}
async fn action_open(State(ctx): State<AppContext>, admin: Admin, Path(name): Path<String>) -> ApiResult {
    admin.require(P::TASKS_EDIT)?;
    Ok(ok(tasks::open_action(&ctx.db, &name).await?.json()))
}
async fn action_run(State(ctx): State<AppContext>, admin: Admin, Path(name): Path<String>) -> ApiResult {
    admin.require(P::TASKS_RUN)?;
    tasks::start_scheduler(ctx.clone());
    Ok(ok(tasks::run_action(&ctx, &name).await?.json()))
}
async fn task_get(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_LIST)?;
    let t = tasks::get(&ctx.db, &id).await?.ok_or_else(|| ApiError::not_found("task", &id))?;
    Ok(ok(t.json()))
}
async fn task_update(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>, Body(b): Body) -> ApiResult {
    admin.require(P::TASKS_EDIT)?;
    Ok(ok(tasks::update(&ctx.db, &id, &b).await?.json()))
}
async fn task_delete(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_REMOVE)?;
    tasks::delete(&ctx.db, &id).await?;
    Ok(no_content())
}
async fn task_run(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_RUN)?;
    tasks::start_scheduler(ctx.clone());
    Ok(ok(tasks::run(&ctx, &id).await?.json()))
}
async fn task_pause(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_RUN)?;
    Ok(ok(tasks::pause(&ctx.db, &id).await?.json()))
}
async fn task_resume(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_RUN)?;
    Ok(ok(tasks::resume(&ctx.db, &id).await?.json()))
}
async fn task_cancel(State(ctx): State<AppContext>, admin: Admin, Path(id): Path<String>) -> ApiResult {
    admin.require(P::TASKS_CANCEL)?;
    Ok(ok(tasks::cancel(&ctx.db, &id).await?.json()))
}

/// The routes of the shared admin, mounted at `/api/admin`.
pub fn routes() -> Routes {
    Routes::new()
        .prefix("/api/admin")
        .add("/login", post(login))
        .add("/me", get(me))
        .add("/logout", post(logout))
        .add("/logout-all", post(logout_all))
        .add("/users", get(users_list).post(user_create))
        .add("/users/{id}", get(user_get).put(user_update).delete(user_delete))
        .add("/users/{id}/roles", put(user_roles))
        .add("/users/{id}/sessions", get(user_sessions))
        .add("/roles", get(roles_list).post(role_create))
        .add("/roles/{id}", get(role_get).put(role_update).delete(role_delete))
        .add("/roles/{id}/permissions", put(role_permissions))
        .add("/permissions", get(permissions_list).post(permission_create))
        .add("/permissions/{id}", get(permission_get).put(permission_update).delete(permission_delete))
        .add("/access", get(access))
        .add("/sessions", get(sessions_list))
        .add("/sessions/{id}", delete(session_delete))
        .add("/tasks", get(tasks_list).post(task_create))
        .add("/tasks/handlers", get(task_handlers))
        .add("/tasks/actions", get(task_actions))
        .add("/tasks/actions/{name}/open", post(action_open))
        .add("/tasks/actions/{name}/run", post(action_run))
        .add("/tasks/{id}", get(task_get).put(task_update).delete(task_delete))
        .add("/tasks/{id}/run", post(task_run))
        .add("/tasks/{id}/pause", post(task_pause))
        .add("/tasks/{id}/resume", post(task_resume))
        .add("/tasks/{id}/cancel", post(task_cancel))
}
