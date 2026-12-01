//! Request tests of the shared admin API (`loco_admin`, mounted at /api/admin): login, the permission gate (401 / 403), users, roles and permissions,
//! sessions, and the system tasks (a run to completion, a failure, a cancel, the e-mail task). English only.
use axum::http::{HeaderName, HeaderValue};
use loco_admin::store::{self, NewUser};
use loco_rs::{app::AppContext, hash, testing::prelude::*, TestServer};
use crm::app::App;
use serde_json::{json, Value};
use serial_test::serial;
use std::time::Duration;

const PASSWORD: &str = "correct-horse";

/// An account made straight in the table (the admin API itself needs one to start from).
async fn account(ctx: &AppContext, email: &str, roles: &[&str]) {
    let hashed = hash::hash_password(PASSWORD).expect("hash");
    store::insert_user(&ctx.db, NewUser { email, name: "Tester", password_hash: &hashed, verified: true, roles: roles.iter().map(|r| (*r).to_string()).collect() }).await.expect("insert user");
}

async fn call(request: &TestServer, token: Option<&str>, method: &str, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut b = match method {
        "POST" => request.post(path),
        "PUT" => request.put(path),
        "DELETE" => request.delete(path),
        _ => request.get(path),
    };
    if let Some(t) = token {
        b = b.add_header(HeaderName::from_static("authorization"), HeaderValue::from_str(&format!("Bearer {t}")).expect("header"));
    }
    let res = match body {
        Some(v) => b.json(&v).await,
        None => b.await,
    };
    (res.status_code().as_u16(), if res.text().is_empty() { Value::Null } else { res.json() })
}

async fn login(request: &TestServer, email: &str) -> (String, Value) {
    let (status, v) = call(request, None, "POST", "/api/admin/login", Some(json!({ "email": email, "password": PASSWORD }))).await;
    assert_eq!(status, 200, "login of {email}: {v}");
    (v["token"].as_str().expect("token").to_string(), v)
}

fn id(v: &Value) -> String {
    v["id"].as_str().expect("id").to_string()
}

async fn wait_for(request: &TestServer, token: &str, task_id: &str, status: &str) -> Value {
    for _ in 0..100 {
        let (_, t) = call(request, Some(token), "GET", &format!("/api/admin/tasks/{task_id}"), None).await;
        if t["status"] == status {
            return t;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the task did not reach `{status}`");
}

#[tokio::test]
#[serial]
async fn login_me_logout() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;

        let (status, v) = call(&request, None, "POST", "/api/admin/login", Some(json!({ "email": "admin@test.example", "password": "nope" }))).await;
        assert_eq!((status, v["error"].as_str()), (401, Some("invalid email or password")));
        let (status, _) = call(&request, None, "GET", "/api/admin/me", None).await;
        assert_eq!(status, 401);
        let (status, v) = call(&request, Some("not-a-token"), "GET", "/api/admin/me", None).await;
        assert_eq!((status, v["error"].as_str()), (401, Some("unauthorized")));

        let (token, v) = login(&request, "ADMIN@test.example").await; // the address is not case sensitive
        assert_eq!(v["user"]["email"], "admin@test.example");
        assert_eq!(v["user"]["is_email_verified"], true);
        assert_eq!(v["roles"], json!(["admin"]));
        let permissions: Vec<&str> = v["permissions"].as_array().expect("permissions").iter().filter_map(Value::as_str).collect();
        assert!(permissions.contains(&"auth.users.list") && permissions.contains(&"system.tasks.run"));

        let (status, me) = call(&request, Some(&token), "GET", "/api/admin/me", None).await;
        assert_eq!(status, 200);
        assert_eq!(me["session_id"], v["session_id"]);

        let (status, _) = call(&request, Some(&token), "POST", "/api/admin/logout", None).await;
        assert_eq!(status, 204);
        let (status, _) = call(&request, Some(&token), "GET", "/api/admin/me", None).await;
        assert_eq!(status, 401, "the session is gone, so is the token");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_permission_gate() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        account(&ctx, "plain@test.example", &["user"]).await;
        account(&ctx, "mod@test.example", &["moderator"]).await;

        // nobody: 401; a person without permissions: 403 on every management route, `me` still works
        let (status, _) = call(&request, None, "GET", "/api/admin/users", None).await;
        assert_eq!(status, 401);
        let (plain, v) = login(&request, "plain@test.example").await;
        assert_eq!(v["permissions"], json!([]));
        for (method, path) in [("GET", "/api/admin/users"), ("GET", "/api/admin/roles"), ("GET", "/api/admin/permissions"), ("GET", "/api/admin/sessions"), ("GET", "/api/admin/tasks"), ("POST", "/api/admin/tasks/some/run"), ("GET", "/api/admin/access")] {
            let (status, body) = call(&request, Some(&plain), method, path, None).await;
            assert_eq!(status, 403, "{method} {path}: {body}");
        }
        let (status, body) = call(&request, Some(&plain), "GET", "/api/admin/users", None).await;
        assert_eq!((status, body["error"].as_str()), (403, Some("forbidden: auth.users.list")));
        assert_eq!(call(&request, Some(&plain), "GET", "/api/admin/me", None).await.0, 200);

        // the moderator carries two permissions: the list and the activation, nothing else
        let (moderator, v) = login(&request, "mod@test.example").await;
        assert_eq!(v["permissions"], json!(["auth.users.activate", "auth.users.list"]));
        assert_eq!(call(&request, Some(&moderator), "GET", "/api/admin/users", None).await.0, 200);
        assert_eq!(call(&request, Some(&moderator), "GET", "/api/admin/access", None).await.0, 200, "any permission opens the catalog");
        let (status, body) = call(&request, Some(&moderator), "POST", "/api/admin/users", Some(json!({ "email": "x@test.example", "password": "long-enough" }))).await;
        assert_eq!((status, body["error"].as_str()), (403, Some("forbidden: auth.users.create")));
        assert_eq!(call(&request, Some(&moderator), "GET", "/api/admin/roles", None).await.0, 403);

        // nobody climbs up through a role: an editor of users cannot hand out the `admin` role, nor a role with permissions he lacks
        let (admin, _) = login(&request, "admin@test.example").await;
        let (_, roles) = call(&request, Some(&admin), "GET", "/api/admin/roles", None).await;
        let role_id = |name: &str| roles["items"].as_array().expect("roles").iter().find(|r| r["name"] == name).map(id).expect("role");
        let (_, perms) = call(&request, Some(&admin), "GET", "/api/admin/permissions", None).await;
        let pick = |name: &str| perms["items"].as_array().expect("items").iter().find(|p| p["name"] == name).map(id).expect("permission");
        let (_, editor_role) = call(&request, Some(&admin), "POST", "/api/admin/roles", Some(json!({ "name": "editor" }))).await;
        let editor_role = id(&editor_role);
        call(&request, Some(&admin), "PUT", &format!("/api/admin/roles/{editor_role}/permissions"), Some(json!({ "ids": [pick("auth.users.list"), pick("auth.users.edit")] }))).await;
        account(&ctx, "editor@test.example", &["editor"]).await;
        let (editor, _) = login(&request, "editor@test.example").await;
        let (_, plain_user) = call(&request, Some(&admin), "GET", "/api/admin/users?q=plain", None).await;
        let plain_id = id(&plain_user["items"][0]);
        let (s, e) = call(&request, Some(&editor), "PUT", &format!("/api/admin/users/{plain_id}/roles"), Some(json!({ "ids": [role_id("admin")] }))).await;
        assert_eq!((s, e["error"].as_str()), (403, Some("forbidden: you cannot grant roles that carry permissions you do not have")));
        let (s, e) = call(&request, Some(&editor), "PUT", &format!("/api/admin/roles/{editor_role}/permissions"), Some(json!({ "ids": [] }))).await;
        assert_eq!((s, e["error"].as_str()), (403, Some("forbidden: auth.roles.edit")));
        // a role that carries only what the editor carries himself is fine
        let (s, _) = call(&request, Some(&editor), "PUT", &format!("/api/admin/users/{plain_id}/roles"), Some(json!({ "ids": [editor_role] }))).await;
        assert_eq!(s, 200);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn users_crud() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        let (admin, v) = login(&request, "admin@test.example").await;
        let me_id = v["user"]["id"].as_str().expect("id").to_string();
        let (_, roles) = call(&request, Some(&admin), "GET", "/api/admin/roles", None).await;
        assert_eq!(roles["total"], 3);
        let role_id = |name: &str| roles["items"].as_array().expect("roles").iter().find(|r| r["name"] == name).map(id).expect("role");

        // validation
        let body = |email: &str, password: &str| json!({ "email": email, "password": password, "profile": { "name": "New Person" }, "role_ids": [role_id("user")] });
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/users", Some(body("nope", "long-enough"))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("invalid email")));
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/users", Some(body("new@test.example", "short"))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("password must be at least 8 characters")));
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/users", Some(json!({ "email": "new@test.example", "password": "long-enough", "role_ids": ["99999"] }))).await;
        assert_eq!((s, e["error"].as_str()), (404, Some("not found: role 99999")));

        // create: 201, the detail with the roles
        let (s, created) = call(&request, Some(&admin), "POST", "/api/admin/users", Some(body("New@Test.example", "long-enough"))).await;
        assert_eq!(s, 201, "{created}");
        assert_eq!(created["email"], "new@test.example");
        assert_eq!(created["profile"]["name"], "New Person");
        assert_eq!(created["is_email_verified"], false);
        assert_eq!(created["roles"], json!([{ "id": role_id("user"), "name": "user" }]));
        let new_id = id(&created);
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/users", Some(body("new@test.example", "long-enough"))).await;
        assert_eq!((s, e["error"].as_str()), (409, Some("already exists: user new@test.example")));
        // an address that is not confirmed cannot sign in
        let (s, e) = call(&request, None, "POST", "/api/admin/login", Some(json!({ "email": "new@test.example", "password": "long-enough" }))).await;
        assert_eq!((s, e["error"].as_str()), (403, Some("email is not confirmed")));

        // list, search, paginate
        let (_, all) = call(&request, Some(&admin), "GET", "/api/admin/users", None).await;
        assert_eq!(all["total"], 2);
        let (_, found) = call(&request, Some(&admin), "GET", "/api/admin/users?q=new%40test", None).await;
        assert_eq!((found["total"].clone(), found["items"].as_array().map(Vec::len)), (json!(1), Some(1)));
        let (_, page) = call(&request, Some(&admin), "GET", "/api/admin/users?limit=1&offset=1", None).await;
        assert_eq!((page["total"].clone(), page["items"].as_array().map(Vec::len)), (json!(2), Some(1)));
        let (s, one) = call(&request, Some(&admin), "GET", &format!("/api/admin/users/{new_id}"), None).await;
        assert_eq!((s, one["email"].as_str()), (200, Some("new@test.example")));
        assert_eq!(call(&request, Some(&admin), "GET", "/api/admin/users/00000000-0000-0000-0000-000000000000", None).await.0, 404);

        // edit: the name, the address, the confirmation (the person can sign in now), the password
        let (s, edited) = call(&request, Some(&admin), "PUT", &format!("/api/admin/users/{new_id}"), Some(json!({ "email": "renamed@test.example", "is_email_verified": true, "profile": { "name": "Renamed" }, "password": "another-pass" }))).await;
        assert_eq!(s, 200, "{edited}");
        assert_eq!((edited["email"].as_str(), edited["is_email_verified"].clone(), edited["profile"]["name"].as_str()), (Some("renamed@test.example"), json!(true), Some("Renamed")));
        let (s, _) = call(&request, None, "POST", "/api/admin/login", Some(json!({ "email": "renamed@test.example", "password": "another-pass" }))).await;
        assert_eq!(s, 200);
        let (s, e) = call(&request, Some(&admin), "PUT", &format!("/api/admin/users/{new_id}"), Some(json!({ "email": "admin@test.example" }))).await;
        assert_eq!((s, e["error"].as_str()), (409, Some("already exists: user admin@test.example")));

        // roles of a person
        let (s, with_roles) = call(&request, Some(&admin), "PUT", &format!("/api/admin/users/{new_id}/roles"), Some(json!({ "ids": [role_id("moderator"), role_id("user")] }))).await;
        assert_eq!(s, 200);
        assert_eq!(with_roles["roles"].as_array().map(Vec::len), Some(2));
        let (s, e) = call(&request, Some(&admin), "PUT", &format!("/api/admin/users/{me_id}/roles"), Some(json!({ "ids": [role_id("user")] }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("you cannot remove the `admin` role from yourself")));

        // delete
        let (s, e) = call(&request, Some(&admin), "DELETE", &format!("/api/admin/users/{me_id}"), None).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("you cannot delete your own account")));
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/users/{new_id}"), None).await.0, 204);
        assert_eq!(call(&request, Some(&admin), "GET", &format!("/api/admin/users/{new_id}"), None).await.0, 404);
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/users/{new_id}"), None).await.0, 404);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn roles_and_permissions() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        account(&ctx, "holder@test.example", &["support"]).await;
        let (admin, _) = login(&request, "admin@test.example").await;

        // a role: validation, create, rename (the people keep it), permissions, delete
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/roles", Some(json!({ "name": "two words" }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("role name must be 1–64 chars without spaces (e.g. `shop-admin`)")));
        let (s, role) = call(&request, Some(&admin), "POST", "/api/admin/roles", Some(json!({ "name": "support" }))).await;
        assert_eq!(s, 201);
        let role_id = id(&role);
        assert_eq!(call(&request, Some(&admin), "POST", "/api/admin/roles", Some(json!({ "name": "support" }))).await.0, 409);
        let (_, perms) = call(&request, Some(&admin), "GET", "/api/admin/permissions", None).await;
        assert!(perms["total"].as_i64().expect("total") >= 17);
        let pick = |name: &str| perms["items"].as_array().expect("items").iter().find(|p| p["name"] == name).map(id).expect("permission");
        let (s, _) = call(&request, Some(&admin), "PUT", &format!("/api/admin/roles/{role_id}/permissions"), Some(json!({ "ids": [pick("auth.users.list")] }))).await;
        assert_eq!(s, 204);
        let (s, e) = call(&request, Some(&admin), "PUT", &format!("/api/admin/roles/{role_id}/permissions"), Some(json!({ "ids": ["999999"] }))).await;
        assert_eq!((s, e["error"].as_str()), (404, Some("not found: permission 999999")));

        // the person who carries the role gets the permission, the rename follows him
        let (holder, v) = login(&request, "holder@test.example").await;
        assert_eq!(v["permissions"], json!(["auth.users.list"]));
        let (s, renamed) = call(&request, Some(&admin), "PUT", &format!("/api/admin/roles/{role_id}"), Some(json!({ "name": "helpdesk" }))).await;
        assert_eq!((s, renamed["name"].as_str()), (200, Some("helpdesk")));
        let (_, me) = call(&request, Some(&holder), "GET", "/api/admin/me", None).await;
        assert_eq!(me["roles"], json!(["helpdesk"]));
        let (_, detail) = call(&request, Some(&admin), "GET", &format!("/api/admin/roles/{role_id}"), None).await;
        assert_eq!((detail["user_count"].clone(), detail["permissions"][0]["name"].as_str()), (json!(1), Some("auth.users.list")));

        // that person cannot grant what he does not have, and not the `admin` role
        let (_, roles) = call(&request, Some(&admin), "GET", "/api/admin/roles", None).await;
        let admin_role = roles["items"].as_array().expect("roles").iter().find(|r| r["name"] == "admin").map(id).expect("admin role");
        let (s, e) = call(&request, Some(&admin), "PUT", &format!("/api/admin/roles/{admin_role}"), Some(json!({ "name": "root" }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("the `admin` role cannot be renamed")));
        let (s, e) = call(&request, Some(&admin), "DELETE", &format!("/api/admin/roles/{admin_role}"), None).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("the `admin` role cannot be deleted")));

        // delete: the role goes off the person
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/roles/{role_id}"), None).await.0, 204);
        assert_eq!(call(&request, Some(&admin), "GET", &format!("/api/admin/roles/{role_id}"), None).await.0, 404);
        let (_, me) = call(&request, Some(&holder), "GET", "/api/admin/me", None).await;
        assert_eq!(me["roles"], json!([]));

        // permissions: custom ones are free, built-in ones are fixed
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/permissions", Some(json!({ "name": "nonsense" }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("a permission is `module.model.action`: three parts of lowercase letters, digits and dashes (e.g. `auth.users.list`)")));
        let (s, custom) = call(&request, Some(&admin), "POST", "/api/admin/permissions", Some(json!({ "module": "shop", "model": "orders", "action": "refund" }))).await;
        assert_eq!((s, custom["name"].as_str(), custom["built_in"].clone()), (201, Some("shop.orders.refund"), json!(false)));
        let custom_id = id(&custom);
        assert_eq!(call(&request, Some(&admin), "POST", "/api/admin/permissions", Some(json!({ "name": "shop.orders.refund" }))).await.0, 409);
        let (s, p) = call(&request, Some(&admin), "PUT", &format!("/api/admin/permissions/{custom_id}"), Some(json!({ "name": "shop.orders.cancel" }))).await;
        assert_eq!((s, p["action"].as_str()), (200, Some("cancel")));
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/permissions/{custom_id}"), None).await.0, 204);
        let builtin = pick("auth.roles.edit");
        let (s, e) = call(&request, Some(&admin), "PUT", &format!("/api/admin/permissions/{builtin}"), Some(json!({ "name": "auth.roles.change" }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("a built-in permission cannot be renamed")));
        let (s, e) = call(&request, Some(&admin), "DELETE", &format!("/api/admin/permissions/{builtin}"), None).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("a built-in permission cannot be deleted")));

        // the catalog for the pickers
        let (s, catalog) = call(&request, Some(&admin), "GET", "/api/admin/access", None).await;
        assert_eq!(s, 200);
        assert!(catalog["roles"].as_array().expect("roles").iter().any(|r| r["name"] == "admin" && r["superuser"] == true));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn sessions_are_listed_and_revoked() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        account(&ctx, "plain@test.example", &["user"]).await;
        let (admin, _) = login(&request, "admin@test.example").await;
        let (first, first_login) = login(&request, "plain@test.example").await;
        let (second, _) = login(&request, "plain@test.example").await;

        let (s, sessions) = call(&request, Some(&admin), "GET", "/api/admin/sessions", None).await;
        assert_eq!((s, sessions["total"].clone()), (200, json!(3)));
        let plain_id = sessions["items"][0]["user_id"].as_str().map(str::to_string).expect("user id");
        let (_, of_user) = call(&request, Some(&admin), "GET", &format!("/api/admin/users/{plain_id}/sessions"), None).await;
        assert!(of_user["total"].as_i64().expect("total") >= 1);
        assert!(sessions["items"][0]["expires_at"].is_string() && sessions["items"][0]["device"].is_string());

        // end one session: that token is dead, the other one lives
        let sid = first_login["session_id"].as_str().expect("sid");
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/sessions/{sid}"), None).await.0, 204);
        assert_eq!(call(&request, Some(&first), "GET", "/api/admin/me", None).await.0, 401);
        assert_eq!(call(&request, Some(&second), "GET", "/api/admin/me", None).await.0, 200);
        let (s, e) = call(&request, Some(&admin), "DELETE", &format!("/api/admin/sessions/{sid}"), None).await;
        assert_eq!((s, e["error"].as_str().map(|m| m.starts_with("not found: session"))), (404, Some(true)));

        // "log out everywhere" ends all of the person's tokens (a token of the cabinet without `sid` too: `tokens_valid_after`)
        assert_eq!(call(&request, Some(&second), "POST", "/api/admin/logout-all", None).await.0, 204);
        assert_eq!(call(&request, Some(&second), "GET", "/api/admin/me", None).await.0, 401);
        assert_eq!(call(&request, Some(&admin), "GET", "/api/admin/me", None).await.0, 200, "other people keep theirs");

        // a changed password ends the sessions of that person
        let (third, _) = login(&request, "plain@test.example").await;
        let (s, _) = call(&request, Some(&admin), "PUT", &format!("/api/admin/users/{plain_id}"), Some(json!({ "password": "brand-new-pass" }))).await;
        assert_eq!(s, 200);
        assert_eq!(call(&request, Some(&third), "GET", "/api/admin/me", None).await.0, 401);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn a_system_task_runs_to_completion() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        let (admin, _) = login(&request, "admin@test.example").await;

        // the registry and the curated actions
        let (_, handlers) = call(&request, Some(&admin), "GET", "/api/admin/tasks/handlers", None).await;
        let names: Vec<&str> = handlers["items"].as_array().expect("items").iter().filter_map(|h| h["name"].as_str()).collect();
        for n in ["demo.progress", "demo.fail", "email.send", "sessions.cleanup", "deploy.config"] {
            assert!(names.contains(&n), "handler {n}");
        }
        let (_, actions) = call(&request, Some(&admin), "GET", "/api/admin/tasks/actions", None).await;
        assert!(actions["items"].as_array().expect("items").iter().any(|a| a["name"] == "email.send"));

        // validation
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "x", "handler": "nope.nothing" }))).await;
        assert_eq!((s, e["error"].as_str()), (400, Some("unknown handler `nope.nothing`")));
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "x", "handler": "demo.progress", "schedule": { "type": "cron", "value": "61 * * * *" } }))).await;
        assert_eq!(s, 400, "{e}");

        // a run: pending -> in progress -> completed, with its steps and a progress of 1
        let (s, task) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "Demo", "handler": "demo.progress", "payload": { "step_ms": 30 }, "schedule": { "type": "delay", "value": 3600 } }))).await;
        assert_eq!(s, 201, "{task}");
        assert_eq!((task["status"].as_str(), task["runs"].clone()), (Some("pending"), json!(0)));
        let task_id = id(&task);
        let (s, started) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{task_id}/run"), None).await;
        assert_eq!((s, started["status"].as_str()), (200, Some("in progress")));
        let (s, e) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{task_id}/run"), None).await;
        assert_eq!((s, e["error"].as_str()), (409, Some("conflict: task is already running")));
        let done = wait_for(&request, &admin, &task_id, "completed").await;
        assert_eq!((done["progress"].clone(), done["runs"].clone(), done["error"].clone()), (json!(1.0), json!(1), Value::Null));
        let steps = done["steps"].as_array().expect("steps");
        assert_eq!(steps.len(), 5);
        assert!(steps.iter().all(|x| x["done"] == true));
        assert!(done["completed_at"].is_string());
        assert_eq!(done["next_run_at"], Value::Null, "a delay runs once");

        // a failure keeps its message
        let (_, failing) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "Failing", "handler": "demo.fail", "payload": { "step_ms": 10 }, "schedule": { "type": "delay", "value": 3600 } }))).await;
        let fail_id = id(&failing);
        call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{fail_id}/run"), None).await;
        let failed = wait_for(&request, &admin, &fail_id, "failed").await;
        assert_eq!(failed["error"], "demo failure: the service did not answer");

        // pause, resume, cancel
        let (_, slow) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "Slow", "handler": "demo.progress", "payload": { "step_ms": 600 }, "schedule": { "type": "delay", "value": 3600 } }))).await;
        let slow_id = id(&slow);
        call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{slow_id}/run"), None).await;
        let (s, paused) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{slow_id}/pause"), None).await;
        assert_eq!((s, paused["status"].as_str()), (200, Some("paused")));
        let (s, resumed) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{slow_id}/resume"), None).await;
        assert_eq!((s, resumed["status"].as_str()), (200, Some("in progress")));
        let (s, cancelled) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{slow_id}/cancel"), None).await;
        assert_eq!((s, cancelled["status"].as_str()), (200, Some("cancelled")));
        tokio::time::sleep(Duration::from_millis(400)).await;
        let (_, after) = call(&request, Some(&admin), "GET", &format!("/api/admin/tasks/{slow_id}"), None).await;
        assert_eq!(after["status"], "cancelled", "the stopped run does not overwrite the cancel");
        let (s, e) = call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{slow_id}/cancel"), None).await;
        assert_eq!((s, e["error"].as_str()), (409, Some("conflict: task is cancelled, nothing to cancel")));

        // edit and delete
        let (s, edited) = call(&request, Some(&admin), "PUT", &format!("/api/admin/tasks/{task_id}"), Some(json!({ "name": "Demo renamed", "schedule": { "type": "interval", "value": 3600 } }))).await;
        assert_eq!((s, edited["name"].as_str(), edited["schedule"].clone()), (200, Some("Demo renamed"), json!({ "type": "interval", "value": 3600 })));
        assert!(edited["next_run_at"].is_string());
        assert_eq!(call(&request, Some(&admin), "DELETE", &format!("/api/admin/tasks/{task_id}"), None).await.0, 204);
        assert_eq!(call(&request, Some(&admin), "GET", &format!("/api/admin/tasks/{task_id}"), None).await.0, 404);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_email_task_sends_through_the_mailer() {
    request::<App, _, _>(|request, ctx| async move {
        account(&ctx, "admin@test.example", &["admin"]).await;
        let (admin, _) = login(&request, "admin@test.example").await;
        let before = ctx.mailer.as_ref().expect("mailer").deliveries().count;

        let (s, task) = call(
            &request,
            Some(&admin),
            "POST",
            "/api/admin/tasks",
            Some(json!({ "name": "Letter", "handler": "email.send", "payload": { "to": "someone@test.example", "subject": "Hello", "body": "A <test> letter" }, "schedule": { "type": "delay", "value": 3600 } })),
        )
        .await;
        assert_eq!(s, 201);
        let task_id = id(&task);
        call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{task_id}/run"), None).await;
        wait_for(&request, &admin, &task_id, "completed").await;
        assert_eq!(ctx.mailer.as_ref().expect("mailer").deliveries().count, before + 1, "one letter went through the mailer");

        // a payload without an address fails the task with a clear message
        let (_, bad) = call(&request, Some(&admin), "POST", "/api/admin/tasks", Some(json!({ "name": "Bad letter", "handler": "email.send", "payload": { "subject": "x" }, "schedule": { "type": "delay", "value": 3600 } }))).await;
        let bad_id = id(&bad);
        call(&request, Some(&admin), "POST", &format!("/api/admin/tasks/{bad_id}/run"), None).await;
        let failed = wait_for(&request, &admin, &bad_id, "failed").await;
        assert_eq!(failed["error"], "the payload needs `to` (an address), `subject` and `body`");

        // the curated action runs the same handler on its own task row
        let (s, row) = call(&request, Some(&admin), "POST", "/api/admin/tasks/actions/email.send/run", None).await;
        assert_eq!((s, row["handler"].as_str()), (200, Some("email.send")));
        wait_for(&request, &admin, &id(&row), "completed").await;
        assert_eq!(ctx.mailer.as_ref().expect("mailer").deliveries().count, before + 2);
        let (s, e) = call(&request, Some(&admin), "POST", "/api/admin/tasks/actions/nothing/run", None).await;
        assert_eq!((s, e["error"].as_str()), (404, Some("not found: action nothing")));
    })
    .await;
}
