//! The forgot-password limits: 3 requests per address and 10 per client address in an hour, counted for unknown addresses too.
use axum::http::{header::RETRY_AFTER, HeaderName, HeaderValue};
use loco_rs::{testing::prelude::*, TestServer};
use crm::app::App;
use serde_json::{json, Value};
use serial_test::serial;

const FORWARDED: &str = "x-forwarded-for";

async fn forgot(request: &TestServer, email: &str, ip: &str) -> (u16, Value, Option<String>) {
    let res = request
        .post("/api/auth/forgot")
        .add_header(HeaderName::from_static(FORWARDED), HeaderValue::from_str(ip).expect("ip"))
        .json(&json!({ "email": email }))
        .await;
    let retry = res.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).map(str::to_string);
    (res.status_code().as_u16(), res.json::<Value>(), retry)
}

#[tokio::test]
#[serial]
async fn a_fourth_forgot_request_for_one_address_is_refused() {
    request::<App, _, _>(|request, _ctx| async move {
        for _ in 0..3 {
            // unknown address: the answer is the same, and it is counted all the same
            assert_eq!(forgot(&request, "nobody@example.com", "10.0.0.1").await.0, 200);
        }
        let (status, body, retry) = forgot(&request, "NoBody@example.com ", "10.0.0.1").await;
        assert_eq!((status, body["error"].as_str()), (429, Some("too many attempts")));
        assert!(retry.and_then(|r| r.parse::<i64>().ok()).is_some_and(|s| (1..=3600).contains(&s)), "Retry-After says when a slot is free");
        // another address from the same client is still served
        assert_eq!(forgot(&request, "other@example.com", "10.0.0.1").await.0, 200);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_client_address_has_its_own_limit() {
    request::<App, _, _>(|request, _ctx| async move {
        for i in 0..10 {
            assert_eq!(forgot(&request, &format!("user{i}@example.com"), "10.0.0.2").await.0, 200, "request {i}");
        }
        assert_eq!(forgot(&request, "user10@example.com", "10.0.0.2").await.0, 429);
        // another client address is not affected; no address at all (no proxy) is not limited by address
        assert_eq!(forgot(&request, "user10@example.com", "10.0.0.3").await.0, 200);
    })
    .await;
}
