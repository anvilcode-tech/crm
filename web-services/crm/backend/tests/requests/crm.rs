//! Request tests of the CRM API (`/api/crm`): every area with its happy path and its main rules, as the legacy service had them. English only.
use loco_rs::testing::prelude::*;
use crm::app::App;
use serde_json::{json, Value};
use serial_test::serial;

use super::helpers::{get, send, sign_up_client};

fn id(v: &Value) -> String {
    v["id"].as_str().expect("id").to_string()
}

/// Makes a call and checks the status; the body.
async fn ok(request: &loco_rs::TestServer, t: &str, method: &str, path: &str, body: Option<Value>, want: u16) -> Value {
    let (status, v) = send(request, t, method, path, body).await;
    assert_eq!(status, want, "{method} {path}: {v}");
    v
}

fn err(v: &Value) -> &str {
    v["error"].as_str().expect("an error text")
}

#[tokio::test]
#[serial]
async fn leads_stages_and_the_reason_of_a_closed_lead() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "leads@example.com").await;
        let lead = ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": " Ada ", "company": "Acme", "email": "ada@acme.test" })), 201).await;
        assert_eq!((lead["name"].as_str(), lead["status"].as_str(), lead["qualification_score"].as_i64(), lead["outcome_reason"].clone()), (Some("Ada"), Some("New"), Some(0), Value::Null));
        let path = format!("/api/crm/leads/{}", id(&lead));

        let bad = ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": "", "company": "Acme", "email": "a@b.c" })), 400).await;
        assert_eq!(err(&bad), "Name is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": "a", "company": "", "email": "a@b.c" })), 400).await), "Company is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": "a", "company": "b", "email": "nope" })), 400).await), "A valid email address is required");
        ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": "a" })), 422).await;

        // the pipeline move
        let moved = ok(&request, &t, "PATCH", &path, Some(json!({ "status": "Qualified", "qualification_score": 70 })), 200).await;
        assert_eq!((moved["status"].as_str(), moved["qualification_score"].as_i64()), (Some("Qualified"), Some(70)));
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "Won", "qualification_score": 90 })), 400).await), "A reason is required for Won or Lost leads");
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "Maybe", "qualification_score": 90 })), 400).await), "Status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost");
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "New", "qualification_score": 101 })), 400).await), "Qualification score must be between 0 and 100");

        // a replace closes it with a reason; the reason goes again when the lead is reopened
        let won = ok(&request, &t, "PUT", &path, Some(json!({ "name": "Ada L", "company": "Acme", "email": "ada@acme.test", "status": "Won", "qualification_score": 100, "outcome_reason": " Signed " })), 200).await;
        assert_eq!((won["status"].as_str(), won["outcome_reason"].as_str()), (Some("Won"), Some("Signed")));
        let reopened = ok(&request, &t, "PUT", &path, Some(json!({ "name": "Ada L", "company": "Acme", "email": "ada@acme.test", "status": "New", "qualification_score": 10, "outcome_reason": "ignored" })), 200).await;
        assert_eq!(reopened["outcome_reason"], Value::Null);
        assert_eq!(get(&request, &t, &path).await.1["name"], "Ada L");

        assert_eq!(err(&ok(&request, &t, "GET", "/api/crm/leads/999999", None, 404).await), "Lead not found");
        assert_eq!(err(&ok(&request, &t, "GET", "/api/crm/leads/not-a-number", None, 404).await), "Lead not found");
        assert_eq!(get(&request, &t, "/api/crm/leads").await.1.as_array().map(Vec::len), Some(1));
        ok(&request, &t, "DELETE", &path, None, 204).await;
        ok(&request, &t, "DELETE", &path, None, 404).await;
    })
    .await;
}

#[tokio::test]
#[serial]
async fn contacts_are_searched_sorted_and_paged() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "contacts@example.com").await;
        for (name, company, title) in [("Grace Hopper", "Navy", "Admiral"), ("Ada Lovelace", "Engines", "CEO"), ("Alan Turing", "Bletchley", ""), ("Linus Torvalds", "Engines", "Fellow")] {
            let email = format!("{}@{}.test", name.to_lowercase().replace(' ', "."), company.to_lowercase());
            ok(&request, &t, "POST", "/api/crm/contacts", Some(json!({ "name": name, "email": email, "company": company, "title": title })), 201).await;
        }
        let page = ok(&request, &t, "GET", "/api/crm/contacts/search", None, 200).await;
        let names: Vec<&str> = page["items"].as_array().expect("items").iter().filter_map(|c| c["name"].as_str()).collect();
        assert_eq!(names, ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Linus Torvalds"]);
        assert_eq!((page["total"].as_i64(), page["page"].as_i64(), page["pages"].as_i64(), page["per_page"].as_i64()), (Some(4), Some(1), Some(1), Some(25)));
        assert_eq!((page["total_all"].as_i64(), page["company_count"].as_i64(), page["with_title"].as_i64()), (Some(4), Some(3), Some(3)));
        assert_eq!(page["companies"][0], json!({ "name": "Engines", "count": 2 }));

        let page = ok(&request, &t, "GET", "/api/crm/contacts/search?q=ENGINES&sort=title&order=desc&per_page=1&page=2", None, 200).await;
        assert_eq!((page["total"].as_i64(), page["pages"].as_i64(), page["page"].as_i64(), page["sort"].as_str(), page["order"].as_str()), (Some(2), Some(2), Some(2), Some("title"), Some("desc")));
        assert_eq!(page["items"][0]["name"], "Ada Lovelace");
        let filtered = ok(&request, &t, "GET", "/api/crm/contacts/search?company=navy", None, 200).await;
        assert_eq!(filtered["total"], 1);
        assert_eq!(filtered["companies"].as_array().map(Vec::len), Some(3), "the facets ignore the company filter");

        // rules
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/contacts", Some(json!({ "name": " ", "email": "a@b.co" })), 400).await), "Name is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/contacts", Some(json!({ "name": "Ada", "email": "ada@-example..com" })), 400).await), "A valid email address is required");
        let c = ok(&request, &t, "POST", "/api/crm/contacts", Some(json!({ "name": " Ada ", "email": " ada@example.com ", "company": " X " })), 201).await;
        assert_eq!((c["name"].as_str(), c["email"].as_str(), c["company"].as_str(), c["title"].as_str()), (Some("Ada"), Some("ada@example.com"), Some("X"), Some("")));
        let path = format!("/api/crm/contacts/{}", id(&c));
        let u = ok(&request, &t, "PUT", &path, Some(json!({ "name": "Ada L", "email": "ada@example.com", "title": "CTO" })), 200).await;
        assert_eq!((u["name"].as_str(), u["company"].as_str(), u["title"].as_str()), (Some("Ada L"), Some(""), Some("CTO")));
        assert_eq!(get(&request, &t, &path).await.1["title"], "CTO");
        assert_eq!(get(&request, &t, "/api/crm/contacts").await.1.as_array().map(Vec::len), Some(5));
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "GET", &path, None, 404).await), "Contact not found");
        assert_eq!(err(&ok(&request, &t, "PUT", &path, Some(json!({ "name": "A", "email": "a@b.co" })), 404).await), "Contact not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn customers_and_their_people() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "customers@example.com").await;
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/customers", Some(json!({ "name": " " })), 400).await), "Customer name is required");
        let a = ok(&request, &t, "POST", "/api/crm/customers", Some(json!({ "name": " Globex ", "industry": " Manufacturing ", "phone": "+1 555" })), 201).await;
        assert_eq!((a["name"].as_str(), a["industry"].as_str(), a["website"].as_str(), a["phone"].as_str()), (Some("Globex"), Some("Manufacturing"), Some(""), Some("+1 555")));
        let path = format!("/api/crm/customers/{}", id(&a));
        let b = ok(&request, &t, "POST", "/api/crm/customers", Some(json!({ "name": "Other" })), 201).await;

        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/contacts"), Some(json!({ "name": "", "email": "a@b.co" })), 400).await), "Contact name is required");
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/contacts"), Some(json!({ "name": "Ada", "email": "nope" })), 400).await), "A valid email address is required");
        let p = ok(&request, &t, "POST", &format!("{path}/contacts"), Some(json!({ "name": " Ada ", "email": "ada@globex.test", "title": "CEO" })), 201).await;
        assert_eq!((p["customer_id"].as_str(), p["name"].as_str(), p["phone"].as_str()), (Some(id(&a).as_str()), Some("Ada"), Some("")));
        assert_eq!(get(&request, &t, &format!("{path}/contacts")).await.1.as_array().map(Vec::len), Some(1));
        assert_eq!(get(&request, &t, &format!("/api/crm/customers/{}/contacts", id(&b))).await.1.as_array().map(Vec::len), Some(0), "people belong to one customer");
        // another customer cannot delete them
        assert_eq!(err(&ok(&request, &t, "DELETE", &format!("/api/crm/customers/{}/contacts/{}", id(&b), id(&p)), None, 404).await), "Customer contact not found");
        ok(&request, &t, "DELETE", &format!("{path}/contacts/{}", id(&p)), None, 204).await;

        let u = ok(&request, &t, "PUT", &path, Some(json!({ "name": "Renamed", "industry": "Energy" })), 200).await;
        assert_eq!((u["name"].as_str(), u["industry"].as_str(), u["phone"].as_str()), (Some("Renamed"), Some("Energy"), Some("")));
        // deleting a customer takes its people with it
        ok(&request, &t, "POST", &format!("{path}/contacts"), Some(json!({ "name": "Bo", "email": "bo@globex.test" })), 201).await;
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "GET", &path, None, 404).await), "Customer not found");
        assert_eq!(err(&ok(&request, &t, "GET", &format!("{path}/contacts"), None, 404).await), "Customer not found");
        let (_, stats) = get(&request, &t, "/api/crm/stats").await;
        assert_eq!(stats["collections"].as_array().and_then(|c| c.iter().find(|x| x["key"] == "customers")).map(|x| x["count"].clone()), Some(json!(1)));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn tasks_timers_and_reminders() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "tasks@example.com").await;
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/tasks", Some(json!({ "title": " ", "priority": "low" })), 400).await), "Title is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/tasks", Some(json!({ "title": "x", "priority": "urgent" })), 400).await), "Priority must be one of: low, medium, high");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/tasks", Some(json!({ "title": "x", "priority": "low", "due_date": "tomorrow" })), 400).await), "Due date must be YYYY-MM-DD");
        let task = ok(&request, &t, "POST", "/api/crm/tasks", Some(json!({ "title": " Call Ada ", "priority": "HIGH", "due_date": "2030-01-02", "assignee": " Alex ", "description": "" })), 201).await;
        assert_eq!(
            (task["title"].as_str(), task["priority"].as_str(), task["status"].as_str(), task["due_date"].as_str(), task["assignee"].as_str(), task["description"].clone()),
            (Some("Call Ada"), Some("high"), Some("todo"), Some("2030-01-02"), Some("Alex"), Value::Null)
        );
        let path = format!("/api/crm/tasks/{}", id(&task));

        let p = ok(&request, &t, "PATCH", &path, Some(json!({ "status": "in_progress" })), 200).await;
        assert_eq!(p["status"], "in_progress");
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "cancelled" })), 400).await), "Status must be one of: todo, in_progress, done");
        let r = ok(&request, &t, "PUT", &path, Some(json!({ "title": "Call Ada now", "priority": "low", "status": "done", "due_date": "" })), 200).await;
        assert_eq!((r["title"].as_str(), r["status"].as_str(), r["due_date"].clone(), r["assignee"].clone()), (Some("Call Ada now"), Some("done"), Value::Null, Value::Null));

        // the timer: start is idempotent, stop ends it, a second stop has nothing to stop
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/time-tracking/stop"), None, 404).await), "No running timer for this task");
        let first = ok(&request, &t, "POST", &format!("{path}/time-tracking/start"), None, 200).await;
        let again = ok(&request, &t, "POST", &format!("{path}/time-tracking/start"), None, 200).await;
        assert_eq!(id(&first), id(&again));
        assert_eq!(first["stopped_at"], Value::Null);
        let stopped = ok(&request, &t, "POST", &format!("{path}/time-tracking/stop"), None, 200).await;
        assert_eq!(id(&stopped), id(&first));
        assert!(stopped["stopped_at"].as_i64().is_some() && stopped["duration_seconds"].as_i64().is_some_and(|d| d >= 0));
        ok(&request, &t, "POST", &format!("{path}/time-tracking/start"), None, 200).await;
        let entries = get(&request, &t, &format!("{path}/time-tracking")).await.1;
        assert_eq!(entries.as_array().map(Vec::len), Some(2));
        assert_eq!(entries[1]["stopped_at"], Value::Null);

        // reminders: only the active ones are listed, dismissing twice is fine
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/reminders"), Some(json!({ "message": "  " })), 400).await), "Reminder message is required");
        let a = ok(&request, &t, "POST", &format!("{path}/reminders"), Some(json!({ "message": " Follow up " })), 201).await;
        ok(&request, &t, "POST", &format!("{path}/reminders"), Some(json!({ "message": "Second" })), 201).await;
        assert_eq!(a["message"], "Follow up");
        assert_eq!(get(&request, &t, &format!("{path}/reminders")).await.1.as_array().map(Vec::len), Some(2));
        let d = ok(&request, &t, "POST", &format!("{path}/reminders/{}/dismiss", id(&a)), None, 200).await;
        assert!(d["dismissed_at"].as_i64().is_some());
        let d2 = ok(&request, &t, "POST", &format!("{path}/reminders/{}/dismiss", id(&a)), None, 200).await;
        assert_eq!(d["dismissed_at"], d2["dismissed_at"]);
        assert_eq!(get(&request, &t, &format!("{path}/reminders")).await.1.as_array().map(Vec::len), Some(1));
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/reminders/99999/dismiss"), None, 404).await), "Reminder not found");

        assert_eq!(err(&ok(&request, &t, "GET", "/api/crm/tasks/99999/time-tracking", None, 404).await), "Task not found");
        // deleting the task takes its timers and reminders
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "GET", &path, None, 404).await), "Task not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn products_and_price_books_with_the_quote_calculation() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "catalog@example.com").await;
        let body = json!({ "name": " Mug ", "sku": " MUG-1 ", "description": " A mug ", "price": 12.5, "stock_status": "IN_STOCK" });
        let p = ok(&request, &t, "POST", "/api/crm/products", Some(body), 201).await;
        assert_eq!((p["name"].as_str(), p["sku"].as_str(), p["price"].as_f64(), p["stock_status"].as_str()), (Some("Mug"), Some("MUG-1"), Some(12.5), Some("in_stock")));
        let path = format!("/api/crm/products/{}", id(&p));
        let mut bad = json!({ "name": "", "sku": "s", "description": "", "price": 1, "stock_status": "in_stock" });
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/products", Some(bad.clone()), 400).await), "Name is required");
        bad["name"] = json!("n");
        bad["sku"] = json!(" ");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/products", Some(bad.clone()), 400).await), "SKU is required");
        bad["sku"] = json!("s");
        bad["price"] = json!(-1);
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/products", Some(bad.clone()), 400).await), "Price must be a nonnegative number");
        bad["price"] = json!(1);
        bad["stock_status"] = json!("plenty");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/products", Some(bad), 400).await), "Stock status must be one of: in_stock, low_stock, out_of_stock");
        let u = ok(&request, &t, "PUT", &path, Some(json!({ "name": "Big mug", "sku": "MUG-2", "description": "", "price": 15, "stock_status": "low_stock" })), 200).await;
        assert_eq!((u["name"].as_str(), u["price"].as_f64()), (Some("Big mug"), Some(15.0)));
        assert_eq!(err(&ok(&request, &t, "GET", "/api/crm/products/99999", None, 404).await), "Product not found");

        // price books
        let tier = |min: i64, price: i64| json!({ "min_quantity": min, "unit_price_minor": price });
        let book = json!({
            "name": " Wholesale ", "currency": "usd",
            "entries": [
                { "product_id": "b", "sku": "B", "name": "Beta", "tiers": [tier(1, 500)] },
                { "product_id": "a", "sku": "A", "name": "Alpha", "tiers": [tier(1, 1000), tier(5, 800)] },
            ],
            "bundles": [{ "id": "ab", "name": "Alpha + Beta", "product_ids": ["a", "b"], "discount_basis_points": 1000 }],
        });
        let created = ok(&request, &t, "POST", "/api/crm/price-books", Some(book.clone()), 201).await;
        assert_eq!((created["name"].as_str(), created["currency"].as_str(), created["entries"][0]["product_id"].as_str()), (Some("Wholesale"), Some("USD"), Some("a")));
        let bpath = format!("/api/crm/price-books/{}", id(&created));
        let q = ok(&request, &t, "POST", &format!("{bpath}/quote"), Some(json!({ "quantities": { "a": 5, "b": 1 } })), 200).await;
        // 5 x 8.00 + 1 x 5.00 = 45.00; the bundle takes 10 % of 8.00 + 5.00 = 1.30
        assert_eq!((q["subtotal_minor"].as_i64(), q["total_discount_minor"].as_i64(), q["total_minor"].as_i64(), q["currency"].as_str()), (Some(4500), Some(130), Some(4370), Some("USD")));
        assert_eq!(q["bundle_discounts"][0]["bundle_id"], "ab");
        assert_eq!(q["lines"][0]["unit_price_minor"], 800);
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{bpath}/quote"), Some(json!({ "quantities": { "nope": 1 } })), 400).await), "Unknown product id: nope");
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{bpath}/quote"), Some(json!({ "quantities": { "a": 0 } })), 400).await), "Quantity for product a must be positive");
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{bpath}/quote"), Some(json!({ "quantities": {} })), 400).await), "A quote must contain at least one product quantity");

        let mut broken = book.clone();
        broken["currency"] = json!("US");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/price-books", Some(broken), 400).await), "Currency must be a three-letter code");
        let mut broken = book.clone();
        broken["entries"][1]["tiers"] = json!([tier(2, 1000)]);
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/price-books", Some(broken), 400).await), "Product a must have a first price tier starting at quantity 1");
        let mut broken = book.clone();
        broken["bundles"][0]["product_ids"] = json!(["a", "zzz"]);
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/price-books", Some(broken), 400).await), "Bundle ab refers to unknown product zzz");
        let mut renamed = book;
        renamed["name"] = json!("Retail");
        assert_eq!(ok(&request, &t, "PUT", &bpath, Some(renamed), 200).await["name"], "Retail");
        assert_eq!(err(&ok(&request, &t, "GET", "/api/crm/price-books/99999", None, 404).await), "Price book not found");
        ok(&request, &t, "DELETE", &bpath, None, 204).await;
        ok(&request, &t, "DELETE", &path, None, 204).await;
    })
    .await;
}

#[tokio::test]
#[serial]
async fn quotes_and_documents() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "quotes@example.com").await;
        let body = json!({ "customer_name": " Globex ", "customer_email": "buyer@globex.test", "currency": "eur", "line_items": [{ "description": " Setup ", "quantity": 2, "unit_price_minor": 1500 }, { "description": "Support", "quantity": 1, "unit_price_minor": 250 }], "valid_until": "30 days", "notes": "" });
        let q = ok(&request, &t, "POST", "/api/crm/documents/quotes", Some(body.clone()), 201).await;
        assert_eq!((q["currency"].as_str(), q["total_minor"].as_i64(), q["status"].as_str(), q["notes"].clone(), q["valid_until"].as_str()), (Some("EUR"), Some(3250), Some("Draft"), Value::Null, Some("30 days")));
        let number = q["quote_number"].as_str().expect("number").to_string();
        assert!(number.starts_with("Q-") && number.len() == 10, "{number}");
        let path = format!("/api/crm/documents/quotes/{}", id(&q));

        let mut bad = body.clone();
        bad["line_items"] = json!([]);
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents/quotes", Some(bad), 400).await), "A quote must contain between 1 and 100 line items");
        let mut bad = body.clone();
        bad["customer_email"] = json!("nope");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents/quotes", Some(bad), 400).await), "A valid customer email address of at most 320 characters is required");
        let mut bad = body.clone();
        bad["line_items"][0]["quantity"] = json!(0);
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents/quotes", Some(bad), 400).await), "Line item quantity must be between 1 and 1000000");

        let sent = ok(&request, &t, "PATCH", &path, Some(json!({ "status": "Sent" })), 200).await;
        assert_eq!(sent["status"], "Sent");
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "Lost" })), 400).await), "Status must be one of: Draft, Sent, Accepted, Declined, Expired");
        let mut replace = body.clone();
        replace["status"] = json!("Accepted");
        replace["line_items"] = json!([{ "description": "One", "quantity": 3, "unit_price_minor": 100 }]);
        let r = ok(&request, &t, "PUT", &path, Some(replace), 200).await;
        assert_eq!((r["quote_number"].as_str(), r["total_minor"].as_i64(), r["status"].as_str()), (Some(number.as_str()), Some(300), Some("Accepted")));
        assert_eq!(get(&request, &t, "/api/crm/documents/quotes").await.1.as_array().map(Vec::len), Some(1));

        // documents
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents", Some(json!({ "title": "", "content": "x" })), 400).await), "Document title is required and must be at most 200 characters");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents", Some(json!({ "title": "t", "content": " " })), 400).await), "Document content is required and must be at most 20000 characters");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/documents", Some(json!({ "title": "t", "content": "c", "quote_id": "99999" })), 400).await), "The linked quote does not exist");
        let d = ok(&request, &t, "POST", "/api/crm/documents", Some(json!({ "title": " Order form ", "content": " Plain text ", "quote_id": id(&q) })), 201).await;
        assert_eq!((d["title"].as_str(), d["content"].as_str(), d["status"].as_str(), d["quote_id"].as_str()), (Some("Order form"), Some("Plain text"), Some("Draft"), Some(id(&q).as_str())));
        let free = ok(&request, &t, "POST", "/api/crm/documents", Some(json!({ "title": "Loose", "content": "c" })), 201).await;
        assert_eq!(free["quote_id"], Value::Null);
        let dpath = format!("/api/crm/documents/{}", id(&d));
        assert_eq!(err(&ok(&request, &t, "PATCH", &dpath, Some(json!({ "title": "t", "content": "c", "status": "Done" })), 400).await), "Status must be one of: Draft, Final");
        let upd = ok(&request, &t, "PATCH", &dpath, Some(json!({ "title": "Order form v2", "content": "New text", "status": "Final" })), 200).await;
        assert_eq!((upd["title"].as_str(), upd["status"].as_str()), (Some("Order form v2"), Some("Final")));

        // a quote with documents cannot go
        assert_eq!(err(&ok(&request, &t, "DELETE", &path, None, 400).await), "Delete the documents linked to this quote first");
        ok(&request, &t, "DELETE", &dpath, None, 204).await;
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "GET", &path, None, 404).await), "Quote not found");
        assert_eq!(err(&ok(&request, &t, "GET", &dpath, None, 404).await), "Document not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn support_tickets() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "support@example.com").await;
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": "", "description": "d", "priority": "low" })), 400).await), "Title is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": "t", "description": " ", "priority": "low" })), 400).await), "Description is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": "x".repeat(121), "description": "d", "priority": "low" })), 400).await), "Title must be no longer than 120 characters");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": "t", "description": "d", "priority": "asap" })), 400).await), "Priority must be one of: low, medium, high");
        let ticket = ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": " Cannot log in ", "description": " help ", "priority": "High" })), 201).await;
        assert_eq!((ticket["title"].as_str(), ticket["priority"].as_str(), ticket["status"].as_str()), (Some("Cannot log in"), Some("high"), Some("open")));
        let path = format!("/api/crm/support/{}", id(&ticket));
        assert_eq!(ok(&request, &t, "PATCH", &path, Some(json!({ "status": "resolved" })), 200).await["status"], "resolved");
        assert_eq!(err(&ok(&request, &t, "PATCH", &path, Some(json!({ "status": "done" })), 400).await), "Status must be one of: open, in_progress, resolved, closed");
        let r = ok(&request, &t, "PUT", &path, Some(json!({ "title": "New title", "description": "d2", "priority": "low", "status": "closed" })), 200).await;
        assert_eq!((r["title"].as_str(), r["status"].as_str()), (Some("New title"), Some("closed")));
        assert_eq!(get(&request, &t, "/api/crm/support").await.1.as_array().map(Vec::len), Some(1));
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "GET", &path, None, 404).await), "Support ticket not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn automation_rules() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "rules@example.com").await;
        let rule = |name: &str, value: &str| json!({ "name": name, "condition": { "field": "qualification_score", "operator": "greater_than", "value": value }, "action": { "kind": "assign_owner", "value": " alex " } });
        let b = ok(&request, &t, "POST", "/api/crm/automation", Some(rule("beta rule", "80")), 201).await;
        let a = ok(&request, &t, "POST", "/api/crm/automation", Some(rule("Alpha rule", "50")), 201).await;
        assert_eq!((a["enabled"].as_bool(), a["action"]["value"].as_str(), a["condition"]["operator"].as_str()), (Some(false), Some("alex"), Some("greater_than")));
        let names: Vec<String> = get(&request, &t, "/api/crm/automation").await.1.as_array().expect("list").iter().map(|r| r["name"].as_str().unwrap_or_default().to_string()).collect();
        assert_eq!(names, ["Alpha rule", "beta rule"], "sorted by name, case-insensitive");

        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/automation", Some(rule(" ", "80")), 400).await), "Rule name is required");
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/automation", Some(rule("r", "101")), 400).await), "Qualification score must be an integer from 0 to 100");
        let status_rule = json!({ "name": "r", "condition": { "field": "lead_status", "operator": "greater_than", "value": "New" }, "action": { "kind": "create_task", "value": "x" } });
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/automation", Some(status_rule), 400).await), "Lead status supports only equals and not_equals");
        let unknown = json!({ "name": "r", "condition": { "field": "email", "operator": "equals", "value": "x" }, "action": { "kind": "create_task", "value": "x" } });
        ok(&request, &t, "POST", "/api/crm/automation", Some(unknown), 422).await;
        let set_status = json!({ "name": "r", "condition": { "field": "lead_status", "operator": "equals", "value": "New" }, "action": { "kind": "set_lead_status", "value": "Nope" } });
        assert_eq!(err(&ok(&request, &t, "POST", "/api/crm/automation", Some(set_status), 400).await), "Lead status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost");

        let path = format!("/api/crm/automation/{}", id(&b));
        assert_eq!(ok(&request, &t, "POST", &format!("{path}/enable"), None, 200).await["enabled"], true);
        // a replace edits the rule and keeps it enabled
        let r = ok(&request, &t, "PUT", &path, Some(rule("beta renamed", "90")), 200).await;
        assert_eq!((r["name"].as_str(), r["condition"]["value"].as_str(), r["enabled"].as_bool()), (Some("beta renamed"), Some("90"), Some(true)));
        assert_eq!(ok(&request, &t, "POST", &format!("{path}/disable"), None, 200).await["enabled"], false);
        assert_eq!(get(&request, &t, &path).await.1["name"], "beta renamed");
        ok(&request, &t, "DELETE", &path, None, 204).await;
        assert_eq!(err(&ok(&request, &t, "POST", &format!("{path}/enable"), None, 404).await), "Automation rule not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn comments_mentions_notifications_and_the_wiki() {
    request::<App, _, _>(|request, ctx| async move {
        let alex = sign_up_client(&request, &ctx, "alex@example.com").await;
        // sam joins the workspace of alex through an invitation (the mentions and the inbox live in a workspace)
        ok(&request, &alex, "POST", "/api/crm/team/invites", Some(json!({ "email": "sam@example.com" })), 201).await;
        let sam = super::helpers::sign_up(&request, &ctx, "sam@example.com").await;
        let (_, me) = get(&request, &alex, "/api/crm/me").await;
        assert_eq!(me["handle"], "alex");

        // comments
        assert_eq!(err(&ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "planet", "entity_id": "1", "body": "hi" })), 400).await), "Entity type must be workspace, project, task, contact, or deal");
        assert_eq!(err(&ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "task", "entity_id": "1", "body": "  " })), 400).await), "Comment is required");
        assert_eq!(err(&ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "task", "entity_id": "1", "body": "x".repeat(4001) })), 400).await), "Comment must be at most 4000 characters");
        let c = ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "task", "entity_id": "7", "body": "Please look, @sam and @alex and @sam." })), 201).await;
        assert_eq!((c["author_id"].as_str(), c["author_name"].as_str(), c["mentions"].clone()), (Some("alex"), Some("Test"), json!(["sam", "alex"])));
        assert!(c["created_at"].as_str().is_some_and(|s| s.ends_with('Z')));
        ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "task", "entity_id": "8", "body": "elsewhere" })), 201).await;
        let listed = get(&request, &alex, "/api/crm/team-hub/comments?entity_type=task&entity_id=7").await.1;
        assert_eq!(listed.as_array().map(Vec::len), Some(1));
        assert_eq!(err(&ok(&request, &alex, "GET", "/api/crm/team-hub/comments?entity_type=task", None, 400).await), "Entity id is required");

        // a mention of somebody else makes a notification; of oneself, none
        let sams = get(&request, &sam, "/api/crm/team-hub/notifications").await.1;
        assert_eq!(sams.as_array().map(Vec::len), Some(1));
        let n = &sams[0];
        assert_eq!((n["user_id"].as_str(), n["actor_id"].as_str(), n["kind"].as_str(), n["message"].as_str(), n["read"].as_bool()), (Some("sam"), Some("alex"), Some("mention"), Some("Test mentioned you in a comment"), Some(false)));
        assert_eq!(get(&request, &alex, "/api/crm/team-hub/notifications").await.1.as_array().map(Vec::len), Some(0));
        // an inbox of another handle can be asked for by name
        assert_eq!(get(&request, &alex, "/api/crm/team-hub/notifications?user_id=sam").await.1.as_array().map(Vec::len), Some(1));
        // only the owner marks it read
        let npath = format!("/api/crm/team-hub/notifications/{}", id(n));
        assert_eq!(err(&ok(&request, &alex, "PATCH", &npath, Some(json!({})), 404).await), "Resource not found");
        let read = ok(&request, &sam, "PATCH", &npath, Some(json!({})), 200).await;
        assert_eq!(read["read"], true);
        ok(&request, &alex, "PATCH", &npath, Some(json!({ "user_id": "sam" })), 200).await;

        // an explicit author wins over the session
        let e = ok(&request, &alex, "POST", "/api/crm/team-hub/comments", Some(json!({ "entity_type": "deal", "entity_id": "d", "body": "hello @sam", "author_id": "bot", "author_name": "Robot" })), 201).await;
        assert_eq!((e["author_id"].as_str(), e["author_name"].as_str()), (Some("bot"), Some("Robot")));
        assert_eq!(get(&request, &sam, "/api/crm/team-hub/notifications").await.1[0]["message"], "Robot mentioned you in a comment");

        // wiki
        assert_eq!(err(&ok(&request, &alex, "POST", "/api/crm/team-hub/wiki", Some(json!({ "title": "", "summary": "s", "body": "b" })), 400).await), "Title is required");
        assert_eq!(err(&ok(&request, &alex, "POST", "/api/crm/team-hub/wiki", Some(json!({ "title": "t", "summary": "s", "body": "" })), 400).await), "Article body is required");
        let first = ok(&request, &alex, "POST", "/api/crm/team-hub/wiki", Some(json!({ "title": " First ", "summary": "s", "body": "b" })), 201).await;
        let second = ok(&request, &sam, "POST", "/api/crm/team-hub/wiki", Some(json!({ "title": "Second", "summary": "s", "body": "b" })), 201).await;
        assert_eq!((first["author_id"].as_str(), second["author_id"].as_str(), first["title"].as_str()), (Some("alex"), Some("sam"), Some("First")));
        let order: Vec<String> = get(&request, &alex, "/api/crm/team-hub/wiki").await.1.as_array().expect("list").iter().map(|a| a["title"].as_str().unwrap_or_default().to_string()).collect();
        assert_eq!(order, ["Second", "First"], "newest first");
        let wpath = format!("/api/crm/team-hub/wiki/{}", id(&first));
        let u = ok(&request, &alex, "PATCH", &wpath, Some(json!({ "title": "First, edited", "summary": "s2", "body": "b2" })), 200).await;
        assert_eq!(u["title"], "First, edited");
        let order: Vec<String> = get(&request, &alex, "/api/crm/team-hub/wiki").await.1.as_array().expect("list").iter().map(|a| a["title"].as_str().unwrap_or_default().to_string()).collect();
        assert_eq!(order[0], "First, edited", "an edit makes it the newest");
        ok(&request, &alex, "DELETE", &wpath, None, 204).await;
        assert_eq!(err(&ok(&request, &alex, "GET", &wpath, None, 404).await), "Resource not found");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn analytics_overview_and_stats() {
    request::<App, _, _>(|request, ctx| async move {
        let t = sign_up_client(&request, &ctx, "stats@example.com").await;
        let empty = get(&request, &t, "/api/crm/overview").await.1;
        assert_eq!((empty["open_leads"].as_i64(), empty["contacts"].as_i64(), empty["recent_tasks"].clone()), (Some(0), Some(0), json!([])));
        for (name, status, reason) in [("A", "New", None), ("B", "New", None), ("C", "Qualified", None), ("D", "Won", Some("Signed"))] {
            let l = ok(&request, &t, "POST", "/api/crm/leads", Some(json!({ "name": name, "company": "Co", "email": "a@b.co" })), 201).await;
            ok(&request, &t, "PATCH", &format!("/api/crm/leads/{}", id(&l)), Some(json!({ "status": status, "qualification_score": 50, "outcome_reason": reason })), 200).await;
        }
        for (i, status) in ["todo", "in_progress", "done"].iter().enumerate() {
            let task = ok(&request, &t, "POST", "/api/crm/tasks", Some(json!({ "title": format!("Task {i}"), "priority": if i == 0 { "high" } else { "low" } })), 201).await;
            ok(&request, &t, "PATCH", &format!("/api/crm/tasks/{}", id(&task)), Some(json!({ "status": status })), 200).await;
        }
        ok(&request, &t, "POST", "/api/crm/support", Some(json!({ "title": "t", "description": "d", "priority": "low" })), 201).await;

        let p = get(&request, &t, "/api/crm/analytics/pipeline").await.1;
        assert_eq!(p, json!({ "total": 4, "counts": [{ "label": "New", "count": 2 }, { "label": "Qualified", "count": 1 }, { "label": "Won", "count": 1 }] }));
        let ta = get(&request, &t, "/api/crm/analytics/tasks").await.1;
        assert_eq!(ta["total"], 3);
        assert_eq!(ta["by_status"], json!([{ "label": "done", "count": 1 }, { "label": "in_progress", "count": 1 }, { "label": "todo", "count": 1 }]));
        assert_eq!(ta["by_priority"], json!([{ "label": "high", "count": 1 }, { "label": "low", "count": 2 }]));

        let o = get(&request, &t, "/api/crm/overview").await.1;
        assert_eq!((o["open_leads"].as_i64(), o["open_tasks"].as_i64(), o["open_tickets"].as_i64()), (Some(3), Some(2), Some(1)));
        assert_eq!(o["leads_by_status"], json!([{ "label": "New", "count": 2 }, { "label": "Qualified", "count": 1 }, { "label": "Won", "count": 1 }]));
        assert_eq!(o["recent_tasks"][0]["title"], "Task 2", "newest first");
        assert_eq!(o["recent_tasks"].as_array().map(Vec::len), Some(3));

        let s = get(&request, &t, "/api/crm/stats").await.1;
        let count = |key: &str| s["collections"].as_array().and_then(|c| c.iter().find(|x| x["key"] == key)).map(|x| x["count"].clone());
        assert_eq!((count("leads"), count("tasks"), count("tickets"), count("contacts")), (Some(json!(4)), Some(json!(3)), Some(json!(1)), Some(json!(0))));
        assert_eq!(s["total"], 8);
        assert_eq!(s["collections"][0]["path"], "/app/leads");
    })
    .await;
}
