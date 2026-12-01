//! The SQL of the admin: raw statements through the `DatabaseConnection` of the app, so the crate does not depend on the entity types of a service.
//! The service only has to have the table `users` with the columns `id` (bigint), `pid` (uuid), `email`, `name`, `password`, `email_verified_at`,
//! `role_names` (jsonb array of role names) and `tokens_valid_after`, `api_key` (the loco `users` table; the migration of this crate adds the two jsonb/timestamp
//! columns when they are missing).
use chrono::{DateTime, FixedOffset, SecondsFormat, Utc};
use sea_orm::{
    ConnectionTrait, DatabaseConnection, DbBackend, DbErr, FromQueryResult, Statement, TransactionTrait, Value,
};
use serde_json::Value as Json;
use std::collections::HashMap;
use uuid::Uuid;

pub type Ts = DateTime<FixedOffset>;

/// A time the way the JSON of the prototype writes it: `2026-11-18T09:00:00.000Z`.
pub fn iso(t: Ts) -> String {
    t.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn st(sql: &str, vals: Vec<Value>) -> Statement {
    Statement::from_sql_and_values(DbBackend::Postgres, sql, vals)
}

// --- users --------------------------------------------------------------------------------------------------------------------------------
#[derive(Debug, Clone, FromQueryResult)]
pub struct UserRow {
    pub id: i64,
    pub pid: Uuid,
    pub email: String,
    pub name: String,
    pub password: String,
    pub email_verified_at: Option<Ts>,
    pub role_names: Json,
    pub created_at: Ts,
    pub tokens_valid_after: Option<Ts>,
    /// The picture of the person as a data URL, when the service keeps one.
    pub avatar: Option<String>,
}

impl UserRow {
    pub fn roles(&self) -> Vec<String> {
        self.role_names.as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default()
    }
    pub fn is_superuser(&self) -> bool {
        self.roles().iter().any(|r| r == crate::catalog::ADMIN_ROLE)
    }
}

// `avatar` is read through to_jsonb: a service whose users have no such column (mobile-parts, crm) just gets NULL
const USER_COLS: &str = "id, pid, email, name, password, email_verified_at, role_names, created_at, tokens_valid_after, (to_jsonb(users) ->> 'avatar') AS avatar";

pub async fn users(db: &DatabaseConnection, q: &str, limit: Option<u64>, offset: u64) -> Result<(u64, Vec<UserRow>), DbErr> {
    let like = format!("%{}%", q.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let filter = if q.trim().is_empty() { "TRUE" } else { "(email ILIKE $1 OR name ILIKE $1)" };
    let vals = |extra: Vec<Value>| -> Vec<Value> { if q.trim().is_empty() { extra } else { std::iter::once(Value::from(like.clone())).chain(extra).collect() } };
    #[derive(FromQueryResult)]
    struct Count {
        n: i64,
    }
    let total = Count::find_by_statement(st(&format!("SELECT count(*) AS n FROM users WHERE {filter}"), vals(vec![]))).one(db).await?.map_or(0, |c| c.n);
    let base = if q.trim().is_empty() { 1 } else { 2 };
    let sql = format!("SELECT {USER_COLS} FROM users WHERE {filter} ORDER BY created_at DESC, id DESC LIMIT ${base} OFFSET ${}", base + 1);
    let rows = UserRow::find_by_statement(st(&sql, vals(vec![Value::from(limit.map_or(i64::MAX, |l| l as i64)), Value::from(offset as i64)]))).all(db).await?;
    Ok((total as u64, rows))
}

pub async fn user_by_pid(db: &DatabaseConnection, pid: Uuid) -> Result<Option<UserRow>, DbErr> {
    UserRow::find_by_statement(st(&format!("SELECT {USER_COLS} FROM users WHERE pid = $1"), vec![pid.into()])).one(db).await
}

pub async fn user_by_id(db: &DatabaseConnection, id: i64) -> Result<Option<UserRow>, DbErr> {
    UserRow::find_by_statement(st(&format!("SELECT {USER_COLS} FROM users WHERE id = $1"), vec![id.into()])).one(db).await
}

pub async fn user_by_email(db: &DatabaseConnection, email: &str) -> Result<Option<UserRow>, DbErr> {
    UserRow::find_by_statement(st(&format!("SELECT {USER_COLS} FROM users WHERE lower(email) = lower($1) LIMIT 1"), vec![email.into()])).one(db).await
}

pub struct NewUser<'a> {
    pub email: &'a str,
    pub name: &'a str,
    pub password_hash: &'a str,
    pub verified: bool,
    pub roles: Vec<String>,
}

pub async fn insert_user(db: &DatabaseConnection, v: NewUser<'_>) -> Result<UserRow, DbErr> {
    let sql = format!(
        "INSERT INTO users (pid, email, password, api_key, name, email_verified_at, role_names) VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() ELSE NULL END, $7) RETURNING {USER_COLS}"
    );
    let pid = Uuid::new_v4();
    let vals = vec![pid.into(), v.email.into(), v.password_hash.into(), format!("lo-{}", Uuid::new_v4()).into(), v.name.into(), v.verified.into(), serde_json::json!(v.roles).into()];
    UserRow::find_by_statement(st(&sql, vals)).one(db).await?.ok_or_else(|| DbErr::Custom("insert returned no row".into()))
}

#[derive(Default)]
pub struct UserPatch {
    pub email: Option<String>,
    pub name: Option<String>,
    pub password_hash: Option<String>,
    pub verified: Option<bool>,
    pub roles: Option<Vec<String>>,
}

pub async fn patch_user(db: &DatabaseConnection, pid: Uuid, p: UserPatch) -> Result<Option<UserRow>, DbErr> {
    let mut sets: Vec<String> = vec!["updated_at = now()".into()];
    let mut vals: Vec<Value> = vec![pid.into()];
    let mut arg = |sets: &mut Vec<String>, col: &str, v: Value| {
        vals.push(v);
        sets.push(format!("{col} = ${}", vals.len()));
    };
    if let Some(v) = p.email {
        arg(&mut sets, "email", v.into());
    }
    if let Some(v) = p.name {
        arg(&mut sets, "name", v.into());
    }
    if let Some(v) = p.password_hash {
        arg(&mut sets, "password", v.into());
        sets.push("tokens_valid_after = now()".into()); // every session of the old password ends
    }
    if let Some(v) = p.roles {
        arg(&mut sets, "role_names", serde_json::json!(v).into());
    }
    if let Some(v) = p.verified {
        // confirming sets the time (kept when it is already confirmed), un-confirming clears it
        vals.push(v.into());
        sets.push(format!("email_verified_at = CASE WHEN ${} THEN COALESCE(email_verified_at, now()) ELSE NULL END", vals.len()));
    }
    let sql = format!("UPDATE users SET {} WHERE pid = $1 RETURNING {USER_COLS}", sets.join(", "));
    UserRow::find_by_statement(st(&sql, vals)).one(db).await
}

pub async fn delete_user(db: &DatabaseConnection, pid: Uuid) -> Result<u64, DbErr> {
    Ok(db.execute_raw(st("DELETE FROM users WHERE pid = $1", vec![pid.into()])).await?.rows_affected())
}

/// "Log out everywhere": every token issued up to now stops working.
pub async fn invalidate_tokens(db: &DatabaseConnection, user_id: i64) -> Result<(), DbErr> {
    db.execute_raw(st("UPDATE users SET tokens_valid_after = now() WHERE id = $1", vec![user_id.into()])).await?;
    Ok(())
}

// --- roles and permissions ---------------------------------------------------------------------------------------------------------------------
#[derive(Debug, Clone, FromQueryResult)]
pub struct RoleRow {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, FromQueryResult)]
pub struct PermRow {
    pub id: i64,
    pub name: String,
}

pub async fn roles(db: &DatabaseConnection) -> Result<Vec<RoleRow>, DbErr> {
    RoleRow::find_by_statement(st("SELECT id, name FROM admin_roles ORDER BY name", vec![])).all(db).await
}

pub async fn role(db: &DatabaseConnection, id: i64) -> Result<Option<RoleRow>, DbErr> {
    RoleRow::find_by_statement(st("SELECT id, name FROM admin_roles WHERE id = $1", vec![id.into()])).one(db).await
}

pub async fn insert_role(db: &DatabaseConnection, name: &str) -> Result<RoleRow, DbErr> {
    RoleRow::find_by_statement(st("INSERT INTO admin_roles (name) VALUES ($1) RETURNING id, name", vec![name.into()])).one(db).await?.ok_or_else(|| DbErr::Custom("no row".into()))
}

/// Renames a role; the people who carry it keep it under the new name.
pub async fn rename_role(db: &DatabaseConnection, id: i64, old: &str, name: &str) -> Result<RoleRow, DbErr> {
    let txn = db.begin().await?;
    txn.execute_raw(st(
        "UPDATE users SET role_names = (SELECT COALESCE(jsonb_agg(CASE WHEN e = to_jsonb($1::text) THEN to_jsonb($2::text) ELSE e END), '[]'::jsonb) FROM jsonb_array_elements(role_names) e) WHERE role_names @> jsonb_build_array($1::text)",
        vec![old.into(), name.into()],
    ))
    .await?;
    let row = RoleRow::find_by_statement(st("UPDATE admin_roles SET name = $2 WHERE id = $1 RETURNING id, name", vec![id.into(), name.into()])).one(&txn).await?.ok_or_else(|| DbErr::Custom("no row".into()))?;
    txn.commit().await?;
    Ok(row)
}

/// Deletes a role and takes it off every person.
pub async fn delete_role(db: &DatabaseConnection, id: i64, name: &str) -> Result<(), DbErr> {
    let txn = db.begin().await?;
    txn.execute_raw(st("UPDATE users SET role_names = role_names - $1::text WHERE role_names @> jsonb_build_array($1::text)", vec![name.into()])).await?;
    txn.execute_raw(st("DELETE FROM admin_roles WHERE id = $1", vec![id.into()])).await?;
    txn.commit().await
}

pub async fn user_count_of_role(db: &DatabaseConnection, name: &str) -> Result<i64, DbErr> {
    #[derive(FromQueryResult)]
    struct C {
        n: i64,
    }
    Ok(C::find_by_statement(st("SELECT count(*) AS n FROM users WHERE role_names @> jsonb_build_array($1::text)", vec![name.into()])).one(db).await?.map_or(0, |c| c.n))
}

pub async fn permissions(db: &DatabaseConnection) -> Result<Vec<PermRow>, DbErr> {
    PermRow::find_by_statement(st("SELECT id, name FROM admin_permissions ORDER BY name", vec![])).all(db).await
}

pub async fn permission(db: &DatabaseConnection, id: i64) -> Result<Option<PermRow>, DbErr> {
    PermRow::find_by_statement(st("SELECT id, name FROM admin_permissions WHERE id = $1", vec![id.into()])).one(db).await
}

pub async fn insert_permission(db: &DatabaseConnection, name: &str) -> Result<PermRow, DbErr> {
    PermRow::find_by_statement(st("INSERT INTO admin_permissions (name) VALUES ($1) RETURNING id, name", vec![name.into()])).one(db).await?.ok_or_else(|| DbErr::Custom("no row".into()))
}

pub async fn rename_permission(db: &DatabaseConnection, id: i64, name: &str) -> Result<PermRow, DbErr> {
    PermRow::find_by_statement(st("UPDATE admin_permissions SET name = $2 WHERE id = $1 RETURNING id, name", vec![id.into(), name.into()])).one(db).await?.ok_or_else(|| DbErr::Custom("no row".into()))
}

pub async fn delete_permission(db: &DatabaseConnection, id: i64) -> Result<(), DbErr> {
    db.execute_raw(st("DELETE FROM admin_permissions WHERE id = $1", vec![id.into()])).await?;
    Ok(())
}

/// role id -> permission ids
pub async fn role_permission_ids(db: &DatabaseConnection) -> Result<HashMap<i64, Vec<i64>>, DbErr> {
    #[derive(FromQueryResult)]
    struct Pair {
        role_id: i64,
        permission_id: i64,
    }
    let mut map: HashMap<i64, Vec<i64>> = HashMap::new();
    for p in Pair::find_by_statement(st("SELECT role_id, permission_id FROM admin_role_permissions", vec![])).all(db).await? {
        map.entry(p.role_id).or_default().push(p.permission_id);
    }
    Ok(map)
}

pub async fn set_role_permissions(db: &DatabaseConnection, role_id: i64, ids: &[i64]) -> Result<(), DbErr> {
    let txn = db.begin().await?;
    txn.execute_raw(st("DELETE FROM admin_role_permissions WHERE role_id = $1", vec![role_id.into()])).await?;
    for id in ids {
        txn.execute_raw(st("INSERT INTO admin_role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", vec![role_id.into(), (*id).into()])).await?;
    }
    txn.commit().await
}

/// The effective permission names of a person: the union over his roles; the `admin` role has every one that exists.
pub async fn permissions_of(db: &DatabaseConnection, u: &UserRow) -> Result<Vec<String>, DbErr> {
    #[derive(FromQueryResult)]
    struct N {
        name: String,
    }
    let rows = if u.is_superuser() {
        N::find_by_statement(st("SELECT name FROM admin_permissions ORDER BY name", vec![])).all(db).await?
    } else {
        N::find_by_statement(st(
            "SELECT DISTINCT p.name FROM admin_permissions p JOIN admin_role_permissions rp ON rp.permission_id = p.id JOIN admin_roles r ON r.id = rp.role_id WHERE $1::jsonb @> jsonb_build_array(r.name) ORDER BY p.name",
            vec![u.role_names.clone().into()],
        ))
        .all(db)
        .await?
    };
    Ok(rows.into_iter().map(|n| n.name).collect())
}

/// Writes the registered (built-in) permissions that are missing: a new one goes to the `admin` role and to the default roles that carry it
/// (a permission the administrator took off a role later stays off, because only a NEW permission is granted).
pub async fn ensure_permissions(db: &DatabaseConnection, names: &[String], grants: &std::collections::BTreeMap<String, Vec<String>>) -> Result<(), DbErr> {
    for name in names {
        let row = PermRow::find_by_statement(st("INSERT INTO admin_permissions (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id, name", vec![name.as_str().into()])).one(db).await?;
        let Some(p) = row else { continue };
        db.execute_raw(st("INSERT INTO admin_role_permissions (role_id, permission_id) SELECT id, $1 FROM admin_roles WHERE name = 'admin' ON CONFLICT DO NOTHING", vec![p.id.into()])).await?;
        for (role, list) in grants {
            if list.iter().any(|n| n == name) {
                db.execute_raw(st("INSERT INTO admin_role_permissions (role_id, permission_id) SELECT id, $1 FROM admin_roles WHERE name = $2 ON CONFLICT DO NOTHING", vec![p.id.into(), role.as_str().into()])).await?;
            }
        }
    }
    Ok(())
}

// --- sessions ----------------------------------------------------------------------------------------------------------------------------
#[derive(Debug, Clone, FromQueryResult)]
pub struct SessionRow {
    pub id: Uuid,
    pub user_pid: Uuid,
    pub user_email: String,
    pub device: String,
    pub ip: String,
    pub created_at: Ts,
    pub last_active: Ts,
    pub expires_at: Ts,
}

const SESSION_SELECT: &str = "SELECT s.id, u.pid AS user_pid, u.email AS user_email, s.device, s.ip, s.created_at, s.last_active, s.expires_at FROM admin_sessions s JOIN users u ON u.id = s.user_id";

pub async fn insert_session(db: &DatabaseConnection, user_id: i64, device: &str, ip: &str, ttl_secs: u64) -> Result<Uuid, DbErr> {
    let sid = Uuid::new_v4();
    db.execute_raw(st(
        "INSERT INTO admin_sessions (id, user_id, device, ip, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5::double precision))",
        vec![sid.into(), user_id.into(), device.into(), ip.into(), (ttl_secs as f64).into()],
    ))
    .await?;
    Ok(sid)
}

/// A live session (not expired); its `last_active` moves on, at most once in half a minute.
pub async fn touch_session(db: &DatabaseConnection, sid: Uuid, user_id: i64) -> Result<bool, DbErr> {
    let r = db
        .execute_raw(st(
            "UPDATE admin_sessions SET last_active = CASE WHEN last_active < now() - interval '30 seconds' THEN now() ELSE last_active END WHERE id = $1 AND user_id = $2 AND expires_at > now()",
            vec![sid.into(), user_id.into()],
        ))
        .await?;
    Ok(r.rows_affected() > 0)
}

pub async fn sessions(db: &DatabaseConnection, user_pid: Option<Uuid>) -> Result<Vec<SessionRow>, DbErr> {
    match user_pid {
        Some(p) => SessionRow::find_by_statement(st(&format!("{SESSION_SELECT} WHERE u.pid = $1 AND s.expires_at > now() ORDER BY s.last_active DESC"), vec![p.into()])).all(db).await,
        None => SessionRow::find_by_statement(st(&format!("{SESSION_SELECT} WHERE s.expires_at > now() ORDER BY s.last_active DESC"), vec![])).all(db).await,
    }
}

pub async fn session(db: &DatabaseConnection, sid: Uuid) -> Result<Option<SessionRow>, DbErr> {
    SessionRow::find_by_statement(st(&format!("{SESSION_SELECT} WHERE s.id = $1"), vec![sid.into()])).one(db).await
}

pub async fn delete_session(db: &DatabaseConnection, sid: Uuid) -> Result<(), DbErr> {
    db.execute_raw(st("DELETE FROM admin_sessions WHERE id = $1", vec![sid.into()])).await?;
    Ok(())
}

pub async fn delete_sessions_of_user(db: &DatabaseConnection, user_id: i64) -> Result<(), DbErr> {
    db.execute_raw(st("DELETE FROM admin_sessions WHERE user_id = $1", vec![user_id.into()])).await?;
    Ok(())
}

/// Removes the sessions that expired (the `sessions.cleanup` task); the number removed.
pub async fn delete_expired_sessions(db: &DatabaseConnection) -> Result<u64, DbErr> {
    Ok(db.execute_raw(st("DELETE FROM admin_sessions WHERE expires_at <= now() OR last_active < now() - interval '30 days'", vec![])).await?.rows_affected())
}
