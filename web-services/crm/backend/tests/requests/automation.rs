//! Request tests of the automation, the site forms, the import and the export (CRM-3). The worker does not run in tests: a round is `engine::tick`. Nothing is sent outside: the
//! webhook here has an address that is refused (a private network). English only.
use crm::{app::App, services::engine};
use loco_rs::testing::prelude::*;
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{send, sign_up, sign_up_client};

async fn ok(request: &loco_rs::TestServer, t: &str, method: &str, path: &str, body: Option<Value>, want: u16) -> Value {
    let (status, v) = send(request, t, method, path, body).await;
    assert_eq!(status, want, "{method} {path}: {v}");
    v
}

async fn rule(request: &loco_rs::TestServer, t: &str, trigger: &str, condition: Value, action: Value) -> String {
    let r = ok(request, t, "POST", "/api/crm/automation", Some(json!({ "name": format!("{trigger} {}", action["kind"]), "trigger": trigger, "days": 0, "condition": condition, "action": action })), 201).await;
    let id = r["id"].as_str().expect("id").to_string();
    ok(request, t, "POST", &format!("/api/crm/automation/{id}/enable"), None, 200).await;
    id
}

fn always() -> Value {
    json!({ "field": "always", "operator": "equals", "value": "" })
}

#[tokio::test]
#[serial]
async fn a_rule_answers_a_lead_once_and_two_rules_cannot_loop() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up_client(&request, &ctx, "ann@example.com").await;
        rule(&request, &ann, "lead_created", always(), json!({ "kind": "assign_owner", "value": "bob" })).await;
        rule(&request, &ann, "stage_changed", json!({ "field": "lead_status", "operator": "equals", "value": "Proposal" }), json!({ "kind": "create_task", "value": "Send the contract" })).await;
        let lead = ok(&request, &ann, "POST", "/api/crm/leads", Some(json!({ "name": "Ada", "company": "Engines", "email": "ada@example.com" })), 201).await;
        let path = format!("/api/crm/leads/{}", lead["id"].as_str().expect("id"));
        engine::tick(&ctx).await.expect("tick");
        assert_eq!(ok(&request, &ann, "GET", &path, None, 200).await["owner"], "bob");
        for score in [10, 20] {
            ok(&request, &ann, "PATCH", &path, Some(json!({ "status": "Proposal", "qualification_score": score })), 200).await;
            engine::tick(&ctx).await.expect("tick");
        }
        let tasks = ok(&request, &ann, "GET", "/api/crm/tasks", None, 200).await;
        assert_eq!((tasks.as_array().map(Vec::len), tasks[0]["title"].as_str(), tasks[0]["assignee"].as_str()), (Some(1), Some("Send the contract"), Some("bob")));

        let before = ok(&request, &ann, "GET", "/api/crm/automation-runs", None, 200).await.as_array().map_or(0, Vec::len);
        for (from, to) in [("Qualified", "Negotiation"), ("Negotiation", "Qualified")] {
            rule(&request, &ann, "stage_changed", json!({ "field": "lead_status", "operator": "equals", "value": from }), json!({ "kind": "set_lead_status", "value": to })).await;
        }
        ok(&request, &ann, "PATCH", &path, Some(json!({ "status": "Qualified", "qualification_score": 20 })), 200).await;
        engine::tick(&ctx).await.expect("tick");
        engine::tick(&ctx).await.expect("tick");
        assert_eq!(ok(&request, &ann, "GET", "/api/crm/automation-runs", None, 200).await.as_array().map_or(0, Vec::len) - before, 5);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn a_site_form_makes_a_lead_and_a_repeat_joins_it() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up_client(&request, &ctx, "ann@example.com").await;
        let all = ok(&request, &ann, "GET", "/api/crm/integrations", None, 200).await;
        let url = all["form"]["url"].as_str().expect("url");
        let hook = url[url.find("/api/").expect("path")..].to_string();
        assert_eq!(request.post(&hook).form(&[("Name", "Ada"), ("Phone", "+7 900 000-00-00"), ("Color", "red")]).await.json::<Value>()["result"], "new");
        assert_eq!(request.post(&hook).json(&json!({ "your-tel": "8 900 000 00 00", "your-message": "Any news?" })).await.json::<Value>()["result"], "repeated");
        assert_eq!(request.post(&hook).json(&json!({ "name": "Nobody" })).await.status_code(), 400);
        assert_eq!(request.post("/api/hooks/leads/wrong").json(&json!({ "phone": "1" })).await.status_code(), 404);
        let leads = ok(&request, &ann, "GET", "/api/crm/leads", None, 200).await;
        assert_eq!(leads.as_array().map(Vec::len), Some(1));
        let note = leads[0]["note"].as_str().unwrap_or_default();
        assert!(note.contains("Color: red") && note.contains("Any news?"), "{note}");
        // a new address stops the old one
        ok(&request, &ann, "POST", "/api/crm/integrations/form/reset", None, 200).await;
        assert_eq!(request.post(&hook).json(&json!({ "phone": "1" })).await.status_code(), 404);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn only_managers_connect_and_take_the_data_and_a_webhook_cannot_reach_inside() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up_client(&request, &ctx, "ann@example.com").await;
        let bob = sign_up(&request, &ctx, "bob@example.com").await;
        ok(&request, &ann, "POST", "/api/crm/team/invites", Some(json!({ "email": "bob@example.com" })), 201).await;
        for (method, path, body) in [("GET", "/api/crm/integrations", None), ("GET", "/api/crm/export", None), ("GET", "/api/crm/export/leads", None), ("POST", "/api/crm/import/leads", Some(json!({ "rows": [] })))] {
            assert_eq!(send(&request, &bob, method, path, body).await.0, 403, "{path}");
        }
        let to_bob = |email: &str| json!({ "name": "Mail", "trigger": "lead_created", "condition": always(), "action": { "kind": "notify_email", "value": email } });
        ok(&request, &ann, "POST", "/api/crm/automation", Some(to_bob("bob@example.com")), 201).await;
        assert_eq!(ok(&request, &ann, "POST", "/api/crm/automation", Some(to_bob("stranger@example.com")), 400).await["error"], "Choose a member of the workspace");

        assert_eq!(send(&request, &ann, "POST", "/api/crm/integrations/webhooks", Some(json!({ "url": "http://example.com", "events": ["lead.created"] }))).await.0, 400);
        let w = ok(&request, &ann, "POST", "/api/crm/integrations/webhooks", Some(json!({ "url": "https://127.0.0.1/x", "events": ["lead.created"] })), 201).await;
        let secret = w["secret"].as_str().expect("secret").to_string();
        ok(&request, &ann, "POST", "/api/crm/leads", Some(json!({ "name": "Ada", "company": "Engines", "email": "ada@example.com" })), 201).await;
        engine::tick(&ctx).await.expect("tick");
        let all = ok(&request, &ann, "GET", "/api/crm/integrations", None, 200).await;
        assert_eq!((all["deliveries"][0]["state"].as_str(), all["deliveries"][0]["error"].as_str()), (Some("waiting"), Some("The address is in a private network")));
        let export = ok(&request, &ann, "GET", "/api/crm/export", None, 200).await;
        assert!(!all.to_string().contains(&secret) && !export.to_string().contains(&secret));
        assert_eq!((export["leads"][0]["name"].as_str(), export["lead_history"][0]["kind"].as_str()), (Some("Ada"), Some("lead.created")));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn an_import_names_what_it_skips_and_starts_no_rules() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up_client(&request, &ctx, "ann@example.com").await;
        rule(&request, &ann, "lead_created", always(), json!({ "kind": "create_task", "value": "Call" })).await;
        let rows = json!([{ "name": "Ada", "phone": "+7 900 000-00-00", "status": "Won", "created": "2025-01-02" }, { "name": "Again", "phone": "89000000000" }, { "name": "Bad", "email": "nope" }, { "name": "" }]);
        let r = ok(&request, &ann, "POST", "/api/crm/import/leads", Some(json!({ "rows": rows })), 200).await;
        let reasons: Vec<&str> = r["skipped"].as_array().expect("skipped").iter().filter_map(|s| s["reason"].as_str()).collect();
        assert_eq!((r["created"].as_i64(), reasons), (Some(1), vec!["Already there", "The e-mail is wrong", "No name"]));
        engine::tick(&ctx).await.expect("tick");
        assert_eq!(ok(&request, &ann, "GET", "/api/crm/automation-runs", None, 200).await, json!([]));
        assert!(ok(&request, &ann, "GET", "/api/crm/leads", None, 200).await[0]["created_at"].as_str().is_some_and(|d| d.starts_with("2025-01-02")));
    })
    .await;
}
