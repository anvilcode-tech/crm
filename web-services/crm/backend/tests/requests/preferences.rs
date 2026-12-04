//! `PUT /api/auth/preferences` (the language of the account), the language of the public pages for a signed-in person, the seed reload and the administrator of a deployment.
use axum::http::header::{ACCEPT_LANGUAGE, COOKIE, SET_COOKIE};
use loco_rs::testing::prelude::*;
use crm::{app::App, seed};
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
async fn a_seed_reload_makes_the_cast_and_their_workspaces() {
    request::<App, _, _>(|request, ctx| async move {
        let deployment = std::env::var("DEPLOYMENT_ENV").ok();
        let reload = || loco_admin::demo::reload(&ctx, false, seed::WIPE, seed::load);
        std::env::set_var("SEED_CONTACTS", "40");
        std::env::set_var("DEPLOYMENT_ENV", "prod");
        reload().await.expect_err("production is never seeded");
        std::env::set_var("DEPLOYMENT_ENV", "local");
        // the second run gives the same as the first
        for _ in 0..2 {
            reload().await.expect("the reload");
            let iron = sign_in(&request, "iron-man@gmail.com", "pass").await;
            let (_, leads) = get(&request, &iron, "/api/crm/leads").await;
            assert_eq!(leads.as_array().map_or(0, Vec::len), 12);
            let (_, page) = get(&request, &iron, "/api/crm/contacts/search?per_page=10").await;
            assert_eq!((page["total_all"].as_i64(), page["items"].as_array().map(Vec::len)), (Some(40), Some(10)));
            let (_, me) = get(&request, &iron, "/api/crm/me").await;
            assert_eq!((me["can_manage"].as_bool(), me["handle"].as_str()), (Some(false), Some("iron-man")));
            // every screen has something to show
            for path in ["/api/crm/tasks", "/api/crm/products", "/api/crm/price-books", "/api/crm/documents/quotes", "/api/crm/documents", "/api/crm/support", "/api/crm/customers", "/api/crm/orders", "/api/crm/sellers", "/api/crm/automation", "/api/crm/team-hub/wiki"] {
                let (status, list) = get(&request, &iron, path).await;
                assert!(status == 200 && list.as_array().is_some_and(|l| !l.is_empty()), "{path}");
            }
            let (_, notes) = get(&request, &iron, "/api/crm/team-hub/notifications").await;
            assert_eq!(notes.as_array().map(Vec::len), Some(2), "the owner was mentioned twice");
            // who is in which workspace
            for (person, want) in [("iron-man", json!([["Demo shop", "owner"]])), ("black-widow", json!([["Demo shop", "admin"]])), ("hulk", json!([["Demo shop", "member"]])), ("nikola-tesla", json!([["Demo shop", "member"], ["Wholesale", "admin"]])), ("doc-brown", json!([["Wholesale", "owner"]])), ("homer-simpson", json!([]))] {
                let token = sign_in(&request, &format!("{person}@gmail.com"), "pass").await;
                let (_, list) = get(&request, &token, "/api/crm/workspaces").await;
                let got: Vec<Value> = list.as_array().expect("list").iter().map(|w| json!([w["name"], w["role"]])).collect();
                assert_eq!(json!(got), want, "{person}");
            }
        }
        std::env::remove_var("SEED_CONTACTS");
        match deployment {
            Some(v) => std::env::set_var("DEPLOYMENT_ENV", v),
            None => std::env::remove_var("DEPLOYMENT_ENV"),
        }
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
