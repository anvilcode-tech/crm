//! Cabinet sessions in the admin's list, the sign in and sign up limits, the production check of the JWT secret.
use axum::http::{header::{ACCEPT_LANGUAGE, COOKIE, RETRY_AFTER}, HeaderName, HeaderValue};
use loco_rs::{testing::prelude::*, TestServer};
use crm::{app::App, models::users};
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{bearer, get, send, sign_in, sign_up, PASSWORD};

async fn session_count(ctx: &loco_rs::app::AppContext, email: &str) -> usize {
    let user = users::Model::find_by_email(&ctx.db, email).await.expect("user");
    loco_admin::store::sessions(&ctx.db, Some(user.pid)).await.expect("sessions").len()
}

#[tokio::test]
#[serial]
async fn a_login_is_a_session_of_the_admin_and_ending_it_ends_the_token() {
    request::<App, _, _>(|request, ctx| async move {
        let first = sign_up(&request, &ctx, "sessions@example.com").await;
        assert_eq!(session_count(&ctx, "sessions@example.com").await, 1, "the login made a session row");
        let second = sign_in(&request, "sessions@example.com", PASSWORD).await;
        assert_eq!(session_count(&ctx, "sessions@example.com").await, 2);
        let user = users::Model::find_by_email(&ctx.db, "sessions@example.com").await.expect("user");
        let rows = loco_admin::store::sessions(&ctx.db, Some(user.pid)).await.expect("sessions");
        assert!(rows.iter().all(|r| !r.device.is_empty()), "a device is recorded: {rows:?}");

        // the admin ends one: its token is dead, the other one lives
        loco_admin::store::delete_session(&ctx.db, rows.iter().find(|r| r.id.to_string() != "").expect("row").id).await.expect("end");
        let alive: Vec<u16> = vec![get(&request, &first, "/api/crm/me").await.0, get(&request, &second, "/api/crm/me").await.0];
        assert!(alive.contains(&401) && alive.contains(&200), "one token ended, one alive: {alive:?}");

        // sign out ends the session of its token
        let live = if get(&request, &first, "/api/crm/me").await.0 == 200 { first } else { second };
        let (k, v) = bearer(&live);
        assert_eq!(request.post("/api/auth/logout").add_header(k, v).await.status_code(), 200);
        assert_eq!(session_count(&ctx, "sessions@example.com").await, 0);
        assert_eq!(get(&request, &live, "/api/crm/me").await.0, 401);

        // "log out everywhere" clears the list too
        let t = sign_in(&request, "sessions@example.com", PASSWORD).await;
        sign_in(&request, "sessions@example.com", PASSWORD).await;
        assert_eq!(send(&request, &t, "POST", "/api/auth/logout-all", None).await.0, 204);
        assert_eq!(session_count(&ctx, "sessions@example.com").await, 0);
    })
    .await;
}

async fn login(request: &TestServer, email: &str, password: &str, ip: &str) -> (u16, Option<String>) {
    let res = request
        .post("/api/auth/login")
        .add_header(HeaderName::from_static("x-forwarded-for"), HeaderValue::from_str(ip).expect("ip"))
        .json(&json!({ "email": email, "password": password }))
        .await;
    (res.status_code().as_u16(), res.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).map(str::to_string))
}

#[tokio::test]
#[serial]
async fn login_and_signup_limits_are_off_by_default_and_work_when_set() {
    request::<App, _, _>(|request, ctx| async move {
        sign_up(&request, &ctx, "limited@example.com").await;
        // off in test: many wrong passwords are not stopped
        for _ in 0..8 {
            assert_eq!(login(&request, "limited@example.com", "wrong", "10.1.0.1").await.0, 401);
        }
        std::env::set_var("LOGIN_RATE_EMAIL", "3");
        std::env::set_var("LOGIN_RATE_IP", "6");
        std::env::set_var("LOGIN_RATE_SIGNUP_IP", "2");
        // 3 failures for one address, unknown addresses counted too (no one can tell who is registered)
        for _ in 0..3 {
            assert_eq!(login(&request, "ghost@example.com", "wrong", "10.1.0.2").await.0, 401);
        }
        let (status, retry) = login(&request, "ghost@example.com", "wrong", "10.1.0.2").await;
        assert_eq!(status, 429);
        assert!(retry.and_then(|r| r.parse::<i64>().ok()).is_some_and(|s| (1..=900).contains(&s)), "Retry-After");
        let body = request.post("/api/auth/login").json(&json!({ "email": "ghost@example.com", "password": "x" })).await;
        assert_eq!(body.json::<Value>()["error"], "too many attempts", "the {{ error }} shape");
        // another address from the same client is served until the client address has its own limit (6)
        assert_eq!(login(&request, "limited@example.com", PASSWORD, "10.1.0.2").await.0, 200, "a good sign in is not a failure");
        for i in 0..2 {
            assert_eq!(login(&request, &format!("other{i}@example.com"), "wrong", "10.1.0.3").await.0, 401);
        }
        // the good sign in forgot the failures of its address
        for _ in 0..2 {
            assert_eq!(login(&request, "limited@example.com", "wrong", "10.1.0.4").await.0, 401);
        }
        assert_eq!(login(&request, "limited@example.com", PASSWORD, "10.1.0.4").await.0, 200);
        for _ in 0..2 {
            assert_eq!(login(&request, "limited@example.com", "wrong", "10.1.0.5").await.0, 401);
        }
        assert_eq!(login(&request, "limited@example.com", "wrong", "10.1.0.5").await.0, 401, "the failures were cleared, so three more are allowed");
        assert_eq!(login(&request, "limited@example.com", PASSWORD, "10.1.0.5").await.0, 429);

        // sign up: 2 per client address in the window
        let signup = |n: usize| {
            request
                .post("/api/auth/register")
                .add_header(HeaderName::from_static("x-forwarded-for"), HeaderValue::from_static("10.2.0.1"))
                .json(&json!({ "name": "N", "email": format!("new{n}@example.com"), "password": "long-enough-1" }))
        };
        assert_eq!(signup(1).await.status_code().as_u16(), 200);
        assert_eq!(signup(2).await.status_code().as_u16(), 200);
        let refused = signup(3).await;
        assert_eq!((refused.status_code().as_u16(), refused.json::<Value>()["error"].as_str().map(str::to_string)), (429, Some("too many attempts".into())));
        assert!(refused.headers().get(RETRY_AFTER).is_some());

        for var in ["LOGIN_RATE_EMAIL", "LOGIN_RATE_IP", "LOGIN_RATE_SIGNUP_IP"] {
            std::env::remove_var(var);
        }
        assert_eq!(login(&request, "ghost@example.com", "wrong", "10.1.0.2").await.0, 401, "off again");
    })
    .await;
}

#[test]
fn production_refuses_a_short_jwt_secret() {
    use loco_rs::{config::Config, environment::Environment};
    let mut config = Config::new(&Environment::Test).expect("the test config");
    let jwt = config.auth.as_mut().and_then(|a| a.jwt.as_mut()).expect("jwt");
    jwt.secret = "too-short-secret".into();
    let err = crm::app::check_jwt_secret(&Environment::Production, &config).expect_err("refused");
    assert!(err.to_string().contains("JWT_SECRET") && err.to_string().contains("32"), "{err}");
    assert!(crm::app::check_jwt_secret(&Environment::Development, &config).is_ok(), "only production is strict");
    let jwt = config.auth.as_mut().and_then(|a| a.jwt.as_mut()).expect("jwt");
    jwt.secret = "x".repeat(32);
    assert!(crm::app::check_jwt_secret(&Environment::Production, &config).is_ok());
}

/// The API answers the English `{ "error": "<text>" }` whatever the language of the request: the React app translates it.
#[tokio::test]
#[serial]
async fn error_texts_stay_english_in_every_language() {
    request::<App, _, _>(|request, ctx| async move {
        let token = sign_up(&request, &ctx, "errors@example.com").await;
        send(&request, &token, "PUT", "/api/auth/preferences", Some(json!({ "locale": "ru" }))).await;
        let bad = json!({ "name": " ", "company": "Acme", "email": "a@b.co" });
        let (k, v) = bearer(&token);
        let res = request.post("/api/crm/leads").add_header(k, v).add_header(ACCEPT_LANGUAGE, "ru-RU,ru;q=0.9").add_header(COOKIE, "lang=ru").json(&bad).await;
        assert_eq!((res.status_code().as_u16(), res.json::<Value>()), (400, json!({ "error": "Name is required" })));
        let visitor = request.post("/api/auth/login").add_header(ACCEPT_LANGUAGE, "ru").json(&json!({ "email": "nobody@example.com", "password": "x" })).await;
        assert_eq!(visitor.json::<Value>()["error"], "unauthorized");
    })
    .await;
}
