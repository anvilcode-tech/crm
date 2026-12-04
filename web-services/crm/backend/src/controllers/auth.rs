use crate::{
    api::{ApiError, ApiJson},
    mailers::auth::AuthMailer,
    models::{
        _entities::users,
        users::{LoginParams, RegisterParams},
    },
    services::{account, rate, viewer::{self, Viewer}},
    views::auth::{CurrentResponse, LoginResponse},
};
use loco_rs::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

pub static EMAIL_DOMAIN_RE: OnceLock<Regex> = OnceLock::new();

fn get_allow_email_domain_re() -> &'static Regex {
    EMAIL_DOMAIN_RE.get_or_init(|| {
        Regex::new(r"@example\.com$|@gmail\.com$").expect("Failed to compile regex")
    })
}

#[derive(Debug, Deserialize, Serialize)]
pub struct ForgotParams {
    pub email: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct ResetParams {
    pub token: String,
    pub password: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct MagicLinkParams {
    pub email: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct ResendVerificationParams {
    pub email: String,
}

/// Register function creates a new user with the given parameters and sends a
/// welcome email to the user
#[debug_handler]
async fn register(
    State(ctx): State<AppContext>,
    headers: axum::http::HeaderMap,
    Json(params): Json<RegisterParams>,
) -> Result<Response> {
    // sign ups per client address in a window (services/rate.rs): on in production, off in development and test
    let (max, window) = rate::sign_in_limit(&ctx, rate::SIGNUP_IP);
    let ip = rate::client_ip(&headers);
    if let Err(e) = rate::check(&ctx.db, rate::SIGNUP_IP, &ip, max, window).await {
        return Ok(e.into_response());
    }
    if max > 0 {
        if let Err(e) = rate::record(&ctx.db, rate::SIGNUP_IP, &ip).await {
            return Ok(e.into_response());
        }
    }
    // the checks of the registration form, in the words of the prototype (a 422 with the message); an address that is taken still answers {}
    if params.password.chars().count() < crate::services::account::MIN_PASSWORD {
        return Ok(ApiError::invalid("Password must be at least {min} characters.").into_response());
    }
    if params.name.trim().is_empty() {
        return Ok(ApiError::invalid("Fill in the “{what}” field.").into_response());
    }
    match crate::services::workspaces::may_sign_up(&ctx.db, &params.email).await {
        Ok(true) => {}
        Ok(false) => return Ok(ApiError::new(axum::http::StatusCode::FORBIDDEN, "Only invited people can sign up here. Ask for an invitation.").into_response()),
        Err(e) => return Ok(e.into_response()),
    }
    let res = users::Model::create_with_password(&ctx.db, &params).await;

    let user = match res {
        Ok(user) => user,
        Err(err) => {
            tracing::info!(
                message = err.to_string(),
                user_email = &params.email,
                "could not register user",
            );
            return format::json(serde_json::json!({}));
        }
    };

    let user = user
        .into_active_model()
        .set_email_verification_sent(&ctx.db)
        .await?;

    AuthMailer::send_welcome(&ctx, &user).await?;

    format::json(serde_json::json!({}))
}

/// Verify register user. if the user not verified his email, he can't login to
/// the system.
#[debug_handler]
async fn verify(State(ctx): State<AppContext>, Path(token): Path<String>) -> Result<Response> {
    let Ok(user) = users::Model::find_by_verification_token(&ctx.db, &token).await else {
        return unauthorized("invalid token");
    };

    if user.email_verified_at.is_some() {
        tracing::info!(pid = user.pid.to_string(), "user already verified");
    } else {
        let active_model = user.into_active_model();
        let user = active_model.verified(&ctx.db).await?;
        tracing::info!(pid = user.pid.to_string(), "user verified");
    }

    format::json(serde_json::json!({}))
}

/// In case the user forgot his password  this endpoints generate a forgot token
/// and send email to the user. In case the email not found in our DB, we are
/// returning a valid request for security reasons (not exposing users DB
/// list).
#[debug_handler]
async fn forgot(
    State(ctx): State<AppContext>,
    headers: axum::http::HeaderMap,
    Json(params): Json<ForgotParams>,
) -> Result<Response> {
    // 3 requests per address and 10 per client address in an hour, unknown addresses counted too (services/rate.rs)
    let email = params.email.trim().to_lowercase();
    let limited = match rate::hit(&ctx.db, rate::FORGOT_EMAIL, &email, rate::limit(rate::FORGOT_EMAIL), rate::HOUR).await {
        Ok(()) => rate::hit(&ctx.db, rate::FORGOT_IP, &rate::client_ip(&headers), rate::limit(rate::FORGOT_IP), rate::HOUR).await,
        Err(e) => Err(e),
    };
    if let Err(e) = limited {
        return Ok(e.into_response());
    }
    let Ok(user) = users::Model::find_by_email(&ctx.db, &params.email).await else {
        // we don't want to expose our users email. if the email is invalid we still
        // returning success to the caller
        return format::json(serde_json::json!({}));
    };

    let user = user
        .into_active_model()
        .set_forgot_password_sent(&ctx.db)
        .await?;

    AuthMailer::forgot_password(&ctx, &user).await?;

    format::json(serde_json::json!({}))
}

/// reset user password by the given parameters
#[debug_handler]
async fn reset(State(ctx): State<AppContext>, Json(params): Json<ResetParams>) -> Result<Response> {
    let Ok(user) = users::Model::find_by_reset_token(&ctx.db, &params.token).await else {
        // we don't want to expose our users email. if the email is invalid we still
        // returning success to the caller
        tracing::info!("reset token not found");

        return unauthorized("invalid token");
    };
    let user_id = user.id;
    user.into_active_model()
        .reset_password(&ctx.db, &params.password)
        .await?;
    let _ = loco_admin::store::delete_sessions_of_user(&ctx.db, user_id).await; // every session of the old password ends

    format::json(serde_json::json!({}))
}

/// A failed sign in counts against the address and the client address (only where those limits are on).
async fn record_failure(ctx: &AppContext, email: &str, ip: &str, email_max: i64, ip_max: i64) {
    if email_max > 0 {
        let _ = rate::record(&ctx.db, rate::LOGIN_EMAIL, email).await;
    }
    if ip_max > 0 {
        let _ = rate::record(&ctx.db, rate::LOGIN_IP, ip).await;
    }
}

/// Creates a user login and returns a token
#[debug_handler]
async fn login(State(ctx): State<AppContext>, headers: axum::http::HeaderMap, Json(params): Json<LoginParams>) -> Result<Response> {
    // failed attempts per address (also for an address nobody has: no one can tell who is registered) and per client address in a window; on in production only
    let email = params.email.trim().to_lowercase();
    let ip = rate::client_ip(&headers);
    let (email_max, window) = rate::sign_in_limit(&ctx, rate::LOGIN_EMAIL);
    let (ip_max, _) = rate::sign_in_limit(&ctx, rate::LOGIN_IP);
    let limited = match rate::check(&ctx.db, rate::LOGIN_EMAIL, &email, email_max, window).await {
        Ok(()) => rate::check(&ctx.db, rate::LOGIN_IP, &ip, ip_max, window).await,
        Err(e) => Err(e),
    };
    if let Err(e) = limited {
        return Ok(e.into_response());
    }
    let Ok(user) = users::Model::find_by_email(&ctx.db, &params.email).await else {
        tracing::debug!(email = params.email, "login attempt with non-existent email");
        record_failure(&ctx, &email, &ip, email_max, ip_max).await;
        return unauthorized("Invalid credentials!");
    };

    if !user.verify_password(&params.password) {
        record_failure(&ctx, &email, &ip, email_max, ip_max).await;
        return unauthorized("unauthorized!");
    }
    let _ = rate::clear(&ctx.db, rate::LOGIN_EMAIL, &email).await; // a good sign in forgets the failures of the address

    // no token for an address nobody has confirmed (the answer after the password check, so it does not tell who is registered)
    if user.email_verified_at.is_none() {
        return Err(Error::CustomError(
            axum::http::StatusCode::FORBIDDEN,
            loco_rs::controller::ErrorDetail::new("not_confirmed", "Confirm your email first"),
        ));
    }

    let jwt_secret = ctx.config.get_jwt_config()?;

    // a session of this device (a row of `admin_sessions`, listed and ended by the admin): the token carries its id
    let token = viewer::open_session(&ctx, &user, &headers).await?;

    // the same token also goes into an HttpOnly cookie: the public pages (Tera) learn who is looking from it, the React cabinet keeps using the token
    let mut res = format::json(LoginResponse::new(&user, &token))?;
    set_auth_cookie(&mut res, &token, jwt_secret.expiration);
    Ok(res)
}

/// `PUT /api/auth/preferences` `{ locale }`: the interface language of the account (`en`, `ru`, or `system` = detect automatically). The same call as teamfind and
/// mobile-parts. The `lang` cookie follows, so the public pages and the next visit of this browser speak the same language.
#[derive(Debug, Deserialize)]
struct PreferencesParams {
    locale: String,
}

async fn preferences(State(ctx): State<AppContext>, Viewer(user): Viewer, ApiJson(b): ApiJson<PreferencesParams>) -> std::result::Result<Response, ApiError> {
    account::set_language(&ctx.db, &user, &b.locale).await?;
    let mut res = format::json(serde_json::json!({ "ok": true }))?;
    crate::i18n::set_cookie(&mut res, if b.locale == "system" { None } else { Some(&b.locale) });
    Ok(res)
}

pub const AUTH_COOKIE: &str = "auth_token";

fn set_auth_cookie(res: &mut Response, token: &str, max_age: u64) {
    let secure = std::env::var("APP_HOST").is_ok_and(|h| h.starts_with("https://"));
    let cookie = format!("{AUTH_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{}", if secure { "; Secure" } else { "" });
    if let Ok(v) = axum::http::HeaderValue::from_str(&cookie) {
        res.headers_mut().append(axum::http::header::SET_COOKIE, v);
    }
}

/// Signing out: the session of the token ends (its row of `admin_sessions` goes) and the cookie goes away.
async fn logout(State(ctx): State<AppContext>, parts: axum::http::request::Parts) -> Result<Response> {
    viewer::end_session(&ctx, &parts).await;
    let mut res = format::json(serde_json::json!({}))?;
    set_auth_cookie(&mut res, "", 0);
    Ok(res)
}

/// "Log out everywhere": every token issued up to now stops working (the cookie goes away too).
async fn logout_all(State(ctx): State<AppContext>, Viewer(user): Viewer) -> std::result::Result<Response, ApiError> {
    account::logout_all(&ctx.db, &user).await?;
    let _ = loco_admin::store::delete_sessions_of_user(&ctx.db, user.id).await; // the sessions the admin lists end too
    let mut res = axum::http::StatusCode::NO_CONTENT.into_response();
    set_auth_cookie(&mut res, "", 0);
    Ok(res)
}

#[debug_handler]
async fn current(auth: auth::JWT, State(ctx): State<AppContext>) -> Result<Response> {
    let user = users::Model::find_by_pid(&ctx.db, &auth.claims.pid).await?;
    format::json(CurrentResponse::new(&user))
}

/// Magic link authentication provides a secure and passwordless way to log in to the application.
///
/// # Flow
/// 1. **Request a Magic Link**:
///    A registered user sends a POST request to `/magic-link` with their email.
///    If the email exists, a short-lived, one-time-use token is generated and sent to the user's email.
///    For security and to avoid exposing whether an email exists, the response always returns 200, even if the email is invalid.
///
/// 2. **Click the Magic Link**:
///    The user clicks the link (/magic-link/{token}), which validates the token and its expiration.
///    If valid, the server generates a JWT and responds with a [`LoginResponse`].
///    If invalid or expired, an unauthorized response is returned.
///
/// This flow enhances security by avoiding traditional passwords and providing a seamless login experience.
async fn magic_link(
    State(ctx): State<AppContext>,
    Json(params): Json<MagicLinkParams>,
) -> Result<Response> {
    let email_regex = get_allow_email_domain_re();
    if !email_regex.is_match(&params.email) {
        tracing::debug!(
            email = params.email,
            "The provided email is invalid or does not match the allowed domains"
        );
        return bad_request("invalid request");
    }

    let Ok(user) = users::Model::find_by_email(&ctx.db, &params.email).await else {
        // we don't want to expose our users email. if the email is invalid we still
        // returning success to the caller
        tracing::debug!(email = params.email, "user not found by email");
        return format::empty_json();
    };

    let user = user.into_active_model().create_magic_link(&ctx.db).await?;
    AuthMailer::send_magic_link(&ctx, &user).await?;

    format::empty_json()
}

/// Verifies a magic link token and authenticates the user.
async fn magic_link_verify(
    Path(token): Path<String>,
    State(ctx): State<AppContext>,
    headers: axum::http::HeaderMap,
) -> Result<Response> {
    let Ok(user) = users::Model::find_by_magic_token(&ctx.db, &token).await else {
        // we don't want to expose our users email. if the email is invalid we still
        // returning success to the caller
        return unauthorized("unauthorized!");
    };

    let user = user.into_active_model().clear_magic_link(&ctx.db).await?;

    let jwt_secret = ctx.config.get_jwt_config()?;
    let token = viewer::open_session(&ctx, &user, &headers).await?;

    let mut res = format::json(LoginResponse::new(&user, &token))?;
    set_auth_cookie(&mut res, &token, jwt_secret.expiration);
    Ok(res)
}

#[debug_handler]
async fn resend_verification_email(
    State(ctx): State<AppContext>,
    Json(params): Json<ResendVerificationParams>,
) -> Result<Response> {
    let Ok(user) = users::Model::find_by_email(&ctx.db, &params.email).await else {
        tracing::info!(
            email = params.email,
            "User not found for resend verification"
        );
        return format::json(serde_json::json!({}));
    };

    if user.email_verified_at.is_some() {
        tracing::info!(
            pid = user.pid.to_string(),
            "User already verified, skipping resend"
        );
        return format::json(serde_json::json!({}));
    }

    let user = user
        .into_active_model()
        .set_email_verification_sent(&ctx.db)
        .await?;

    AuthMailer::send_welcome(&ctx, &user).await?;
    tracing::info!(pid = user.pid.to_string(), "Verification email re-sent");

    format::json(serde_json::json!({}))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("/api/auth")
        .add("/register", post(register))
        .add("/verify/{token}", get(verify))
        .add("/login", post(login))
        .add("/logout", post(logout))
        .add("/logout-all", post(logout_all))
        .add("/preferences", put(preferences))
        .add("/forgot", post(forgot))
        .add("/reset", post(reset))
        .add("/current", get(current))
        .add("/magic-link", post(magic_link))
        .add("/magic-link/{token}", get(magic_link_verify))
        .add("/resend-verification-mail", post(resend_verification_email))
}
