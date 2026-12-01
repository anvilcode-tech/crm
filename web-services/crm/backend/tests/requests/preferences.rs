//! `PUT /api/auth/preferences` (the language of the account), the language of the public pages for a signed-in person, and the demo accounts.
use axum::http::header::{ACCEPT_LANGUAGE, COOKIE, SET_COOKIE};
use loco_rs::testing::prelude::*;
use crm::{app::App, initializers::demo_users};
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{bearer, get, send, sign_in, sign_up};

#[tokio::test]
#[serial]
async fn the_language_of_the_account() {
    request::<App, _, _>(|request, ctx| async move {
        assert_eq!(request.put("/api/auth/preferences").json(&json!({ "locale": "ru" })).await.status_code(), 401, "a session is needed");
        let token = sign_up(&request, &ctx, "lang@example.com").await;
        let t = token.as_str();

        let (status, body) = send(&request, t, "PUT", "/api/auth/preferences", Some(json!({ "locale": "xx" }))).await;
        assert_eq!(status, 422, "{body}");
        let (status, _) = send(&request, t, "PUT", "/api/auth/preferences", Some(json!({}))).await;
        assert_eq!(status, 422, "a body without the locale");

        let (k, v) = bearer(t);
        let res = request.put("/api/auth/preferences").add_header(k, v).json(&json!({ "locale": "ru" })).await;
        assert_eq!(res.status_code(), 200);
        assert_eq!(res.json::<Value>(), json!({ "ok": true }));
        assert!(res.headers().get(SET_COOKIE).is_some_and(|c| c.to_str().unwrap_or("").starts_with("lang=ru")), "the cookie follows the account");
        let (_, me) = get(&request, t, "/api/crm/me").await;
        assert_eq!(me["locale"], "ru");

        // the account wins over the cookie and the header on the public pages; a visitor without a session still follows the cookie
        let page = |cookie: &'static str| {
            let (k, v) = bearer(t);
            request.get("/").add_header(k, v).add_header(COOKIE, cookie).add_header(ACCEPT_LANGUAGE, "en")
        };
        assert!(page("lang=en").await.text().contains("lang=\"ru\""));
        assert!(request.get("/").add_header(COOKIE, "lang=en").await.text().contains("lang=\"en\""));
        // an explicit ?lang= is a choice of this visit and wins over the account
        let (k, v) = bearer(t);
        assert!(request.get("/?lang=en").add_header(k, v).await.text().contains("lang=\"en\""));

        // `system` (detect automatically) clears it: the cookie and the header decide again
        let (status, _) = send(&request, t, "PUT", "/api/auth/preferences", Some(json!({ "locale": "system" }))).await;
        assert_eq!(status, 200);
        let (_, me) = get(&request, t, "/api/crm/me").await;
        assert_eq!(me["locale"], Value::Null);
        assert!(page("lang=en").await.text().contains("lang=\"en\""));

        // the language switch of the public pages saves the choice on the account of a signed-in person
        let (k, v) = bearer(t);
        let switch = request.get("/lang/ru").add_header(k, v).await;
        assert_eq!(switch.status_code(), 303);
        let (_, me) = get(&request, t, "/api/crm/me").await;
        assert_eq!(me["locale"], "ru");
        // the HttpOnly cookie of the login carries the same session to the pages
        let login = request.post("/api/auth/login").json(&json!({ "email": "lang@example.com", "password": super::helpers::PASSWORD })).await;
        let cookie = login.headers().get(SET_COOKIE).and_then(|c| c.to_str().ok()).and_then(|c| c.split(';').next()).unwrap_or("").to_string();
        assert!(cookie.starts_with("auth_token="));
        let html = request.get("/").add_header(COOKIE, cookie.as_str()).add_header(ACCEPT_LANGUAGE, "en").await;
        assert!(html.text().contains("lang=\"ru\""), "the cookie of the login brings the account language to the pages");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_demo_accounts_and_data_are_made_once() {
    request::<App, _, _>(|request, ctx| async move {
        std::env::set_var("SEED_CONTACTS", "40");
        demo_users::ensure_all(&ctx).await.expect("the demo accounts");
        let user = sign_in(&request, "user@mail.com", "pass").await;
        let (_, leads) = get(&request, &user, "/api/crm/leads").await;
        let count = leads.as_array().map_or(0, Vec::len);
        assert_eq!(count, 12);
        let (_, page) = get(&request, &user, "/api/crm/contacts/search?per_page=10").await;
        assert_eq!((page["total_all"].as_i64(), page["items"].as_array().map(Vec::len)), (Some(40), Some(10)));
        let (_, me) = get(&request, &user, "/api/crm/me").await;
        assert_eq!(me["can_manage"], false);
        let admin = sign_in(&request, "admin@mail.com", "admin").await;
        let (_, me) = get(&request, &admin, "/api/crm/me").await;
        assert_eq!((me["can_manage"].as_bool(), me["roles"].clone()), (Some(true), json!(["admin", "user"])));
        // every screen has something to show
        for path in ["/api/crm/tasks", "/api/crm/products", "/api/crm/price-books", "/api/crm/documents/quotes", "/api/crm/documents", "/api/crm/support", "/api/crm/accounts", "/api/crm/automation", "/api/crm/team-hub/wiki"] {
            let (status, list) = get(&request, &user, path).await;
            assert!(status == 200 && list.as_array().is_some_and(|l| !l.is_empty()), "{path}");
        }
        let (_, notes) = get(&request, &user, "/api/crm/team-hub/notifications").await;
        assert!(notes.as_array().is_some_and(|n| !n.is_empty()), "the demo user was mentioned");
        // running it again changes nothing
        demo_users::ensure_all(&ctx).await.expect("again");
        let (_, leads) = get(&request, &user, "/api/crm/leads").await;
        assert_eq!(leads.as_array().map_or(0, Vec::len), count);
        std::env::remove_var("SEED_CONTACTS");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_administrator_of_a_deployed_backend_is_made_from_the_environment() {
    use crm::{initializers::owner::ensure_owner, models::users};
    request::<App, _, _>(|request, ctx| async move {
        ensure_owner(&ctx, "Owner@Example.com", "owner-pass-1").await.expect("the owner");
        let token = sign_in(&request, "owner@example.com", "owner-pass-1").await;
        let (_, me) = get(&request, &token, "/api/crm/me").await;
        assert_eq!(me["can_manage"], true);

        // a second start keeps the password; an account that exists only gets the role
        ensure_owner(&ctx, "owner@example.com", "another-pass-2").await.expect("again");
        assert_eq!(request.post("/api/auth/login").json(&json!({ "email": "owner@example.com", "password": "another-pass-2" })).await.status_code(), 401);
        let plain = super::helpers::sign_up(&request, &ctx, "plain@example.com").await;
        assert_eq!(get(&request, &plain, "/api/crm/me").await.1["can_manage"], false);
        ensure_owner(&ctx, "plain@example.com", "ignored-pass-3").await.expect("promote");
        let user = users::Model::find_by_email(&ctx.db, "plain@example.com").await.expect("user");
        assert!(user.verify_password(super::helpers::PASSWORD), "the password stays");
        assert_eq!(get(&request, &plain, "/api/crm/me").await.1["can_manage"], true);
    })
    .await;
}
