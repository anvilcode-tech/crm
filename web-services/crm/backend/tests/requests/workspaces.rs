//! Request tests of the SaaS isolation (organizations, workspaces, the team) and of the sales areas (sellers, orders, finance). English only.
use loco_rs::testing::prelude::*;
use crm::app::App;
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{bearer, get, send, sign_up, sign_up_client};

async fn ok(request: &loco_rs::TestServer, t: &str, method: &str, path: &str, body: Option<Value>, want: u16) -> Value {
    let (status, v) = send(request, t, method, path, body).await;
    assert_eq!(status, want, "{method} {path}: {v}");
    v
}

fn id(v: &Value) -> String {
    v["id"].as_str().expect("id").to_string()
}

async fn in_workspace(request: &loco_rs::TestServer, t: &str, workspace: &str, path: &str) -> (u16, Value) {
    let (k, v) = bearer(t);
    let res = request.get(path).add_header(k, v).add_header(axum::http::HeaderName::from_static("x-workspace"), axum::http::HeaderValue::from_str(workspace).expect("header")).await;
    (res.status_code().as_u16(), if res.text().is_empty() { Value::Null } else { res.json() })
}

#[tokio::test]
#[serial]
async fn workspaces_are_isolated_and_shared_only_by_invitation() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up(&request, &ctx, "ann@example.com").await;
        // no workspace yet
        assert_eq!(send(&request, &ann, "GET", "/api/crm/customers", None).await.0, 409);
        assert_eq!(ok(&request, &ann, "POST", "/api/crm/workspaces", Some(json!({ "name": " " })), 400).await["error"], "Workspace name is required");
        let shop = ok(&request, &ann, "POST", "/api/crm/workspaces", Some(json!({ "name": "Shop", "currency": "usd" })), 201).await;
        assert_eq!((shop["role"].as_str(), shop["currency"].as_str()), (Some("owner"), Some("USD")));
        let second = ok(&request, &ann, "POST", "/api/crm/workspaces", Some(json!({ "name": "Second" })), 201).await;
        assert_eq!(shop["organization"]["id"], second["organization"]["id"], "one organization per client");
        ok(&request, &ann, "POST", "/api/crm/customers", Some(json!({ "name": "Globex" })), 201).await;
        assert_eq!(in_workspace(&request, &ann, &id(&second), "/api/crm/customers").await.1.as_array().map(Vec::len), Some(0), "the data of a workspace stays in it");

        let bob = sign_up_client(&request, &ctx, "bob@example.com").await;
        assert_eq!(get(&request, &bob, "/api/crm/customers").await.1.as_array().map(Vec::len), Some(0));
        let (status, body) = in_workspace(&request, &bob, &id(&shop), "/api/crm/customers").await;
        assert_eq!((status, body["error"].as_str()), (404, Some("Workspace not found")), "another client cannot open the workspace");

        // the owner invites bob, who has an account: he joins at once as a member
        let added = ok(&request, &ann, "POST", "/api/crm/team/invites", Some(json!({ "email": "BOB@example.com" })), 201).await;
        assert_eq!(added["status"], "added");
        assert_eq!(in_workspace(&request, &bob, &id(&shop), "/api/crm/customers").await.1.as_array().map(Vec::len), Some(1));
        assert_eq!(get(&request, &bob, "/api/crm/workspaces").await.1.as_array().map(Vec::len), Some(2));
        // a member does not manage the team
        let (k, v) = bearer(&bob);
        let res = request.post("/api/crm/team/invites").add_header(k, v).add_header(axum::http::HeaderName::from_static("x-workspace"), axum::http::HeaderValue::from_str(&id(&shop)).expect("h")).json(&json!({ "email": "x@example.com" })).await;
        assert_eq!(res.status_code().as_u16(), 403);

        // an address without an account waits as an invitation
        let inv = ok(&request, &ann, "POST", "/api/crm/team/invites", Some(json!({ "email": "cat@example.com", "role": "admin" })), 201).await;
        assert_eq!(inv["status"], "invited");
        let team = ok(&request, &ann, "GET", "/api/crm/team", None, 200).await;
        assert_eq!((team["members"].as_array().map(Vec::len), team["invites"].as_array().map(Vec::len)), (Some(2), Some(1)));
        let cat = sign_up(&request, &ctx, "cat@example.com").await;
        let workspaces = ok(&request, &cat, "GET", "/api/crm/workspaces", None, 200).await;
        assert_eq!((workspaces[0]["name"].as_str(), workspaces[0]["role"].as_str()), (Some("Shop"), Some("admin")));

        // the support view lists every organization (admins only)
        assert_eq!(send(&request, &ann, "GET", "/api/crm/admin/organizations", None).await.0, 403);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn orders_book_their_income_and_sellers_earn_a_commission() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "sales@example.com").await;
        let customer = ok(&request, &t, "POST", "/api/crm/customers", Some(json!({ "name": "Globex", "email": "buy@globex.test" })), 201).await;
        let seller = ok(&request, &t, "POST", "/api/crm/sellers", Some(json!({ "name": "Olivia", "commission_percent": 10 })), 201).await;
        assert_eq!(ok(&request, &t, "POST", "/api/crm/sellers", Some(json!({ "name": "x", "commission_percent": 120 })), 400).await["error"], "Commission must be between 0 and 100");
        assert_eq!(ok(&request, &t, "POST", "/api/crm/orders", Some(json!({ "items": [] })), 400).await["error"], "An order needs at least one item");
        let order = ok(&request, &t, "POST", "/api/crm/orders", Some(json!({
            "customer_id": id(&customer), "seller_id": id(&seller),
            "items": [{ "name": "Widget", "quantity": 3, "unit_price": 10.5 }, { "name": "Box", "quantity": 1, "unit_price": 2 }],
        })), 201).await;
        assert_eq!((order["number"].as_str(), order["status"].as_str(), order["total_minor"].as_i64(), order["customer_name"].as_str()), (Some("ORD-0001"), Some("new"), Some(3350), Some("Globex")));
        let path = format!("/api/crm/orders/{}", id(&order));
        assert_eq!(ok(&request, &t, "GET", "/api/crm/finance", None, 200).await["summary"]["income_minor"], 0);
        ok(&request, &t, "PATCH", &path, Some(json!({ "status": "paid" })), 200).await;
        ok(&request, &t, "PATCH", &path, Some(json!({ "status": "shipped" })), 200).await;
        let fin = ok(&request, &t, "GET", "/api/crm/finance", None, 200).await;
        assert_eq!(fin["summary"]["income_minor"], 3350, "the income is booked once");
        ok(&request, &t, "POST", "/api/crm/finance/entries", Some(json!({ "kind": "expense", "amount": 10, "category": "Rent" })), 201).await;
        assert_eq!(ok(&request, &t, "POST", "/api/crm/finance/entries", Some(json!({ "kind": "gift", "amount": 1 })), 400).await["error"], "Kind must be one of: income, expense");
        assert_eq!(ok(&request, &t, "GET", "/api/crm/finance", None, 200).await["summary"]["balance_minor"], 2350);
        let s = ok(&request, &t, "GET", &format!("/api/crm/sellers/{}", id(&seller)), None, 200).await;
        assert_eq!((s["orders"].as_i64(), s["revenue_minor"].as_i64(), s["commission_minor"].as_i64()), (Some(1), Some(3350), Some(335)));
        assert_eq!(ok(&request, &t, "GET", &format!("/api/crm/customers/{}/orders", id(&customer)), None, 200).await.as_array().map(Vec::len), Some(1));
    })
    .await;
}
