//! Request tests of the people of a workspace (CRM-10): departments, positions, the people fields of a member and who sees money. English only.
use loco_rs::testing::prelude::*;
use crm::app::App;
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{send, sign_up, sign_up_client};

async fn ok(request: &loco_rs::TestServer, t: &str, method: &str, path: &str, body: Option<Value>, want: u16) -> Value {
    let (status, v) = send(request, t, method, path, body).await;
    assert_eq!(status, want, "{method} {path}: {v}");
    v
}

fn id(v: &Value) -> String {
    v["id"].as_str().expect("id").to_string()
}

#[tokio::test]
#[serial]
async fn departments_positions_and_the_cost_of_a_member() {
    request::<App, _, _>(|request, ctx| async move {
        let ann = sign_up_client(&request, &ctx, "ann@example.com").await;
        let dev = ok(&request, &ann, "POST", "/api/crm/team/departments", Some(json!({ "name": "Development" })), 201).await;
        assert_eq!(ok(&request, &ann, "POST", "/api/crm/team/departments", Some(json!({ "name": " development " })), 409).await["error"], "There is already a department with this name");
        assert_eq!(ok(&request, &ann, "POST", "/api/crm/team/departments", Some(json!({ "name": " " })), 400).await["error"], "Department name is required");
        let backend = ok(&request, &ann, "POST", "/api/crm/team/positions", Some(json!({ "department_id": id(&dev), "name": "Backend developer", "default_salary_minor": 25_000_000 })), 201).await;
        assert_eq!(ok(&request, &ann, "POST", "/api/crm/team/positions", Some(json!({ "department_id": id(&dev), "name": "QA", "default_salary_minor": -1 })), 400).await["error"], "Salary cannot be negative");

        // bob joins; the position brings its default salary, the hours set the cost of an hour
        let bob = sign_up(&request, &ctx, "bob@example.com").await;
        ok(&request, &ann, "POST", "/api/crm/team/invites", Some(json!({ "email": "bob@example.com" })), 201).await;
        let team = ok(&request, &ann, "GET", "/api/crm/team", None, 200).await;
        let bob_id = team["members"].as_array().expect("members").iter().find(|m| m["email"] == "bob@example.com").map(id).expect("bob");
        let team = ok(&request, &ann, "PATCH", &format!("/api/crm/team/members/{bob_id}"), Some(json!({ "position_id": id(&backend), "hours_per_month": 160 })), 200).await;
        let b = team["members"].as_array().expect("members").iter().find(|m| m["email"] == "bob@example.com").cloned().expect("bob");
        assert_eq!((b["position"].as_str(), b["department"].as_str()), (Some("Backend developer"), Some("Development")));
        assert_eq!((b["salary_minor"].as_i64(), b["hour_cost_minor"].as_i64()), (Some(25_000_000), Some(156_250)));
        assert_eq!(ok(&request, &ann, "PATCH", &format!("/api/crm/team/members/{bob_id}"), Some(json!({ "hours_per_month": 0 })), 400).await["error"], "Hours a month must be between 1 and 744");
        let deps = ok(&request, &ann, "GET", "/api/crm/team/departments", None, 200).await;
        assert_eq!((deps[0]["members"].as_u64(), deps[0]["payroll_minor"].as_i64()), (Some(1), Some(25_000_000)));

        // bob, a plain member, sees positions but no money and changes nothing
        let mine = ok(&request, &bob, "GET", "/api/crm/team", None, 200).await;
        let me = mine["members"].as_array().expect("members").iter().find(|m| m["me"] == true).cloned().expect("me");
        assert_eq!((me["position"].as_str(), me["salary_minor"].is_null(), me["hour_cost_minor"].is_null()), (Some("Backend developer"), true, true));
        assert!(ok(&request, &bob, "GET", "/api/crm/team/departments", None, 200).await[0]["payroll_minor"].is_null());
        assert_eq!(send(&request, &bob, "POST", "/api/crm/team/departments", Some(json!({ "name": "Sales" }))).await.0, 403);
        assert_eq!(send(&request, &bob, "PATCH", &format!("/api/crm/team/members/{bob_id}"), Some(json!({ "salary_minor": 1 }))).await.0, 403);
        let detail = ok(&request, &bob, "GET", &format!("/api/crm/team/members/{bob_id}"), None, 200).await;
        assert_eq!((detail["me"].as_bool(), detail["can_manage"].as_bool(), detail["open_tasks"].as_u64()), (Some(true), Some(false), Some(0)));

        // deleting the department deletes its positions; bob keeps his salary but has no position
        assert_eq!(send(&request, &ann, "DELETE", &format!("/api/crm/team/departments/{}", id(&dev)), None).await.0, 204);
        let team = ok(&request, &ann, "GET", "/api/crm/team", None, 200).await;
        let b = team["members"].as_array().expect("members").iter().find(|m| m["email"] == "bob@example.com").cloned().expect("bob");
        assert_eq!((b["position"].is_null(), b["salary_minor"].as_i64()), (true, Some(25_000_000)));
    })
    .await;
}
