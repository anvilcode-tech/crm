//! Accounts and sessions: argon2 passwords, random session tokens of which only the SHA-256 is stored.
use anvilcrm_sdk::{prelude::*, sqlx::PgPool, Config};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use sha2::{Digest, Sha256};

/// How long a session lives.
pub const SESSION_DAYS: i64 = 30;

pub fn hash_password(password: &str) -> ApiResult<String> {
    Argon2::default().hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng)).map(|h| h.to_string()).map_err(ApiError::internal)
}

#[must_use]
pub fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash).is_ok_and(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok())
}

#[must_use]
pub fn token_hash(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

/// `EXISTS (...)`: whether the user `u` carries the superuser role `admin` (a column of a query over `users u`).
pub const IS_ADMIN_SQL: &str = "EXISTS (SELECT 1 FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'admin')";

/// Where a request comes from: the browser (`User-Agent`) and the address (`X-Forwarded-For` of the proxy).
pub struct Client {
    pub user_agent: String,
    pub ip: String,
}

impl Client {
    #[must_use]
    pub fn of(headers: &axum::http::HeaderMap) -> Self {
        let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or_default();
        Self {
            user_agent: text("user-agent").chars().take(300).collect(),
            ip: text("x-forwarded-for").split(',').next().unwrap_or_default().trim().chars().take(64).collect(),
        }
    }
}

/// A new session; the token goes to the client once, the database keeps its hash. Answers the token and the public id of the session.
pub async fn open_session(db: &PgPool, user_id: Uuid, client: &Client) -> ApiResult<(String, Uuid)> {
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let id = sqlx::query_scalar("INSERT INTO sessions (token_hash, user_id, user_agent, ip, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id")
        .bind(token_hash(&token))
        .bind(user_id)
        .bind(&client.user_agent)
        .bind(&client.ip)
        .bind(i32::try_from(SESSION_DAYS).unwrap_or(30))
        .fetch_one(db)
        .await?;
    Ok((token, id))
}

/// "Chrome · macOS" from a user agent (the `deviceLabel` of the shared admin).
#[must_use]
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
    if os.is_empty() { browser.to_string() } else { format!("{browser} · {os}") }
}

pub async fn close_session(db: &PgPool, token: &str) -> ApiResult<()> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1").bind(token_hash(token)).execute(db).await?;
    Ok(())
}

/// Creates an account or puts its name and password back (the id, the roles and the sessions stay); `is_admin` also gives it the role `admin` (it never takes
/// the role away). Used by the env administrator and by demo seeds.
pub async fn upsert_user(db: &PgPool, email: &str, name: &str, password_hash: &str, is_admin: bool) -> ApiResult<Uuid> {
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
         RETURNING id",
    )
    .bind(email.trim().to_lowercase())
    .bind(name)
    .bind(password_hash)
    .fetch_one(db)
    .await?;
    if is_admin {
        sqlx::query("INSERT INTO admin_user_roles (user_id, role_id) SELECT $1, id FROM admin_roles WHERE name = 'admin' ON CONFLICT DO NOTHING").bind(id).execute(db).await?;
    }
    Ok(id)
}

/// The administrator of the installation, `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`: created or restored at every start. Without both variables nothing happens.
pub async fn ensure_admin(db: &PgPool) -> ApiResult<()> {
    let (Some(login), Some(password)) = (Config::var("APP_ADMIN_LOGIN"), Config::var("APP_ADMIN_PASSWORD")) else {
        tracing::warn!("APP_ADMIN_LOGIN / APP_ADMIN_PASSWORD are not set: no administrator account");
        return Ok(());
    };
    upsert_user(db, &login, "Administrator", &hash_password(&password)?, true).await?;
    Ok(())
}
