//! Counts for the screens: the analytics distributions, the overview of the first screen and the record counts of the admin page.
use std::collections::BTreeMap;

use sea_orm::{DatabaseConnection, EntityTrait, PaginatorTrait, QueryOrder, QuerySelect};
use serde_json::{json, Value};

use super::leads::STAGES;
use crate::{api::ApiResult, models::_entities::{account_contacts, accounts, automation_rules, comments, contacts, documents, leads, price_books, products, quotes, support_tickets, tasks, wiki_articles}};

/// The statuses that mean "done with" for the overview ("open" = not one of these).
const CLOSED: [&str; 7] = ["won", "lost", "done", "completed", "closed", "resolved", "converted"];

/// Counts of the values, labels sorted; an empty value is `Unspecified`.
#[must_use]
pub fn count_values(values: impl IntoIterator<Item = String>) -> Vec<Value> {
    let mut counts = BTreeMap::<String, usize>::new();
    for v in values {
        let label = if v.trim().is_empty() { "Unspecified".to_owned() } else { v.trim().to_owned() };
        *counts.entry(label).or_default() += 1;
    }
    counts.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect()
}

fn is_closed(status: &str) -> bool {
    CLOSED.contains(&status.trim().to_lowercase().as_str())
}

async fn lead_statuses(db: &DatabaseConnection) -> ApiResult<Vec<String>> {
    Ok(leads::Entity::find().select_only().column(leads::Column::Status).into_tuple::<String>().all(db).await?)
}

pub async fn pipeline(db: &DatabaseConnection) -> ApiResult<Value> {
    let statuses = lead_statuses(db).await?;
    Ok(json!({ "total": statuses.len(), "counts": count_values(statuses) }))
}

pub async fn tasks(db: &DatabaseConnection) -> ApiResult<Value> {
    let rows = tasks::Entity::find().all(db).await?;
    Ok(json!({
        "total": rows.len(),
        "by_status": count_values(rows.iter().map(|t| t.status.clone())),
        "by_priority": count_values(rows.iter().map(|t| t.priority.clone())),
    }))
}

pub async fn overview(db: &DatabaseConnection) -> ApiResult<Value> {
    let statuses = lead_statuses(db).await?;
    let open_leads = statuses.iter().filter(|s| !is_closed(s)).count();
    let mut by_status: Vec<(String, usize)> = Vec::new();
    for s in &statuses {
        let label = if s.trim().is_empty() { "Unspecified".to_string() } else { s.trim().to_string() };
        match by_status.iter_mut().find(|(l, _)| *l == label) {
            Some(e) => e.1 += 1,
            None => by_status.push((label, 1)),
        }
    }
    by_status.sort_by_key(|(l, _)| STAGES.iter().position(|s| s.eq_ignore_ascii_case(l)).unwrap_or(STAGES.len()));
    let task_statuses: Vec<String> = tasks::Entity::find().select_only().column(tasks::Column::Status).into_tuple::<String>().all(db).await?;
    let ticket_statuses: Vec<String> = support_tickets::Entity::find().select_only().column(support_tickets::Column::Status).into_tuple::<String>().all(db).await?;
    let recent = tasks::Entity::find().order_by_desc(tasks::Column::Id).limit(6).all(db).await?;
    Ok(json!({
        "open_leads": open_leads,
        "open_tasks": task_statuses.iter().filter(|s| !is_closed(s)).count(),
        "contacts": contacts::Entity::find().count(db).await?,
        "open_tickets": ticket_statuses.iter().filter(|s| !is_closed(s)).count(),
        "leads_by_status": by_status.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect::<Vec<_>>(),
        "recent_tasks": recent.iter().map(|t| json!({ "id": t.id.to_string(), "title": t.title, "status": t.status })).collect::<Vec<_>>(),
    }))
}

/// The record counts per collection (the admin page "Workspace data").
pub async fn stats(db: &DatabaseConnection) -> ApiResult<Value> {
    let counts = [
        ("leads", "Leads", "/app/leads", leads::Entity::find().count(db).await?),
        ("contacts", "Contacts", "/app/contacts", contacts::Entity::find().count(db).await?),
        ("accounts", "Accounts", "/app/accounts", accounts::Entity::find().count(db).await?),
        ("account_contacts", "Account contacts", "/app/accounts", account_contacts::Entity::find().count(db).await?),
        ("tasks", "Tasks", "/app/tasks", tasks::Entity::find().count(db).await?),
        ("products", "Products", "/app/inventory", products::Entity::find().count(db).await?),
        ("price_books", "Price books", "/app/price-books", price_books::Entity::find().count(db).await?),
        ("quotes", "Quotes", "/app/quotes", quotes::Entity::find().count(db).await?),
        ("documents", "Documents", "/app/documents", documents::Entity::find().count(db).await?),
        ("tickets", "Support tickets", "/app/support", support_tickets::Entity::find().count(db).await?),
        ("rules", "Automation rules", "/app/automation", automation_rules::Entity::find().count(db).await?),
        ("articles", "Wiki articles", "/app/wiki", wiki_articles::Entity::find().count(db).await?),
        ("comments", "Comments", "/app/comments", comments::Entity::find().count(db).await?),
    ];
    let total: u64 = counts.iter().map(|c| c.3).sum();
    let collections: Vec<Value> = counts.iter().map(|(key, label, path, count)| json!({ "key": key, "label": label, "path": path, "count": count })).collect();
    Ok(json!({ "collections": collections, "total": total }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_counted_by_label_and_blank_is_unspecified() {
        let c = count_values(["todo", "in_progress", "todo", "", "  "].map(String::from));
        assert_eq!(c, vec![json!({ "label": "Unspecified", "count": 2 }), json!({ "label": "in_progress", "count": 1 }), json!({ "label": "todo", "count": 2 })]);
    }

    #[test]
    fn closed_statuses_are_not_open() {
        assert!(is_closed("Won") && is_closed(" DONE ") && is_closed("resolved"));
        assert!(!is_closed("New") && !is_closed("in_progress") && !is_closed("open"));
    }
}
