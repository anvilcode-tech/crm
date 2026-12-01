use loco_rs::testing::prelude::*;
use crm::{app::App, models::users};
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{get, send, sign_in, sign_up, PASSWORD};

#[tokio::test]
#[serial]
async fn register_verify_login() {
    request::<App, _, _>(|request, ctx| async move {
        let email = "new@example.com";
        let res = request.post("/api/auth/register").json(&json!({ "name": "New", "email": email, "password": PASSWORD })).await;
        assert_eq!(res.status_code(), 200);
        assert_eq!(res.json::<Value>(), json!({}));
        assert_eq!(ctx.mailer.as_ref().expect("mailer").deliveries().count, 1, "the confirmation mail");

        // an address that is taken answers the same: nobody learns who is registered
        let again = request.post("/api/auth/register").json(&json!({ "name": "New", "email": email, "password": PASSWORD })).await;
        assert_eq!(again.status_code(), 200);
        assert_eq!(again.json::<Value>(), json!({}));

        // a short password or an empty name is a 422 with the text of the form
        let short = request.post("/api/auth/register").json(&json!({ "name": "X", "email": "x@example.com", "password": "short" })).await;
        assert_eq!(short.status_code(), 422);
        assert_eq!(short.json::<Value>()["error"], "Password must be at least {min} characters.");

        // not confirmed: 403 not_confirmed, after the password check
        let early = request.post("/api/auth/login").json(&json!({ "email": email, "password": PASSWORD })).await;
        assert_eq!(early.status_code(), 403);
        assert_eq!(early.json::<Value>()["error"], "not_confirmed");
        let wrong = request.post("/api/auth/login").json(&json!({ "email": email, "password": "nope" })).await;
        assert_eq!(wrong.status_code(), 401);

        let user = users::Model::find_by_email(&ctx.db, email).await.expect("user");
        let bad = request.get("/api/auth/verify/not-a-token").await;
        assert_eq!(bad.status_code(), 401);
        let ok = request.get(&format!("/api/auth/verify/{}", user.email_verification_token.expect("token"))).await;
        assert_eq!(ok.status_code(), 200);

        let login = request.post("/api/auth/login").json(&json!({ "email": email, "password": PASSWORD })).await;
        assert_eq!(login.status_code(), 200);
        let body = login.json::<Value>();
        assert!(body["token"].as_str().is_some_and(|t| !t.is_empty()));
        assert_eq!(body["is_verified"], true);
        assert!(login.headers().get("set-cookie").is_some_and(|c| c.to_str().unwrap_or("").starts_with("auth_token=")), "the token is also an HttpOnly cookie");
        let token = body["token"].as_str().expect("token").to_string();

        // the cabinet sees who signed in: the handle is the part of the address before the @
        let (status, me) = get(&request, &token, "/api/crm/me").await;
        assert_eq!(status, 200);
        assert_eq!((me["email"].as_str(), me["handle"].as_str(), me["can_manage"].as_bool()), (Some(email), Some("new"), Some(false)));
        assert_eq!(me["roles"], json!(["user"]));
        let current = get(&request, &token, "/api/auth/current").await.1;
        assert_eq!((current["email"].as_str(), current["name"].as_str()), (Some(email), Some("New")));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn forgot_and_reset_password() {
    request::<App, _, _>(|request, ctx| async move {
        let email = "reset@example.com";
        let old = sign_up(&request, &ctx, email).await;

        // the same answer for an unknown address
        let unknown = request.post("/api/auth/forgot").json(&json!({ "email": "nobody@example.com" })).await;
        assert_eq!(unknown.status_code(), 200);
        let forgot = request.post("/api/auth/forgot").json(&json!({ "email": email })).await;
        assert_eq!(forgot.status_code(), 200);

        let dead = request.post("/api/auth/reset").json(&json!({ "token": "nope", "password": "another-password" })).await;
        assert_eq!(dead.status_code(), 401);

        let user = users::Model::find_by_email(&ctx.db, email).await.expect("user");
        let reset = request.post("/api/auth/reset").json(&json!({ "token": user.reset_token.expect("token"), "password": "another-password" })).await;
        assert_eq!(reset.status_code(), 200);

        // every session of the old password ended
        assert_eq!(get(&request, &old, "/api/crm/me").await.0, 401);
        let fresh = sign_in(&request, email, "another-password").await;
        assert_eq!(get(&request, &fresh, "/api/crm/me").await.0, 200);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn logout_everywhere_ends_every_token() {
    request::<App, _, _>(|request, ctx| async move {
        let email = "pw@example.com";
        let a = sign_up(&request, &ctx, email).await;
        let b = sign_in(&request, email, PASSWORD).await;
        assert_eq!(get(&request, &a, "/api/crm/me").await.0, 200);
        let (status, _) = send(&request, &a, "POST", "/api/auth/logout-all", None).await;
        assert_eq!(status, 204);
        assert_eq!(get(&request, &a, "/api/crm/me").await.0, 401);
        assert_eq!(get(&request, &b, "/api/crm/me").await.0, 401);
        let c = sign_in(&request, email, PASSWORD).await;
        assert_eq!(get(&request, &c, "/api/crm/me").await.0, 200);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_api_needs_a_session() {
    request::<App, _, _>(|request, _ctx| async move {
        for path in [
            "/api/crm/me", "/api/crm/overview", "/api/crm/stats", "/api/crm/leads", "/api/crm/contacts", "/api/crm/contacts/search", "/api/crm/accounts", "/api/crm/tasks",
            "/api/crm/products", "/api/crm/price-books", "/api/crm/documents", "/api/crm/documents/quotes", "/api/crm/support", "/api/crm/automation",
            "/api/crm/team-hub/comments", "/api/crm/team-hub/notifications", "/api/crm/team-hub/wiki", "/api/crm/analytics/pipeline", "/api/crm/analytics/tasks",
        ] {
            let res = request.get(path).await;
            assert_eq!(res.status_code(), 401, "{path}");
            assert_eq!(res.json::<Value>(), json!({ "error": "unauthorized" }));
        }
        assert_eq!(request.post("/api/crm/leads").json(&json!({ "name": "a", "company": "b", "email": "a@b.c" })).await.status_code(), 401);
        // the languages on offer are public
        let locales = request.get("/api/locales").await;
        assert_eq!(locales.status_code(), 200);
        assert!(locales.json::<Value>()["locales"].as_array().is_some_and(|l| l.iter().any(|v| v == "en")));
    })
    .await;
}
