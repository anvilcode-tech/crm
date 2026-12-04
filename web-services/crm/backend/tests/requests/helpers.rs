use axum::http::{HeaderName, HeaderValue};
use loco_rs::{app::AppContext, TestServer};
use crm::models::users;
use serde_json::{json, Value};

pub const PASSWORD: &str = "correct-horse";

pub fn bearer(token: &str) -> (HeaderName, HeaderValue) {
    (HeaderName::from_static("authorization"), HeaderValue::from_str(&format!("Bearer {token}")).expect("header"))
}

/// Registers an account, confirms its address through the mailed link and signs in; the token of the session.
pub async fn sign_up(request: &TestServer, ctx: &AppContext, email: &str) -> String {
    let res = request.post("/api/auth/register").json(&json!({ "name": "Test", "email": email, "password": PASSWORD })).await;
    assert_eq!(res.status_code(), 200);
    let user = users::Model::find_by_email(&ctx.db, email).await.expect("the account exists");
    let verify = request.get(&format!("/api/auth/verify/{}", user.email_verification_token.expect("token"))).await;
    assert_eq!(verify.status_code(), 200);
    sign_in(request, email, PASSWORD).await
}

/// A client of the SaaS: signs up and creates a first workspace (the data routes work inside a workspace); the token.
pub async fn sign_up_client(request: &TestServer, ctx: &AppContext, email: &str) -> String {
    let t = sign_up(request, ctx, email).await;
    let (status, _) = send(request, &t, "POST", "/api/crm/workspaces", Some(json!({ "name": "Main" }))).await;
    assert_eq!(status, 201, "the first workspace");
    t
}

pub async fn sign_in(request: &TestServer, email: &str, password: &str) -> String {
    let res = request.post("/api/auth/login").json(&json!({ "email": email, "password": password })).await;
    assert_eq!(res.status_code(), 200, "sign in");
    res.json::<Value>()["token"].as_str().expect("token").to_string()
}

pub async fn get(request: &TestServer, token: &str, path: &str) -> (u16, Value) {
    let (k, v) = bearer(token);
    let res = request.get(path).add_header(k, v).await;
    (res.status_code().as_u16(), if res.text().is_empty() { Value::Null } else { res.json() })
}

pub async fn send(request: &TestServer, token: &str, method: &str, path: &str, body: Option<Value>) -> (u16, Value) {
    let (k, v) = bearer(token);
    let builder = match method {
        "POST" => request.post(path),
        "PUT" => request.put(path),
        "PATCH" => request.patch(path),
        "DELETE" => request.delete(path),
        _ => request.get(path),
    }
    .add_header(k, v);
    let res = match body {
        Some(b) => builder.json(&b).await,
        None => builder.await,
    };
    (res.status_code().as_u16(), if res.text().is_empty() { Value::Null } else { res.json() })
}
