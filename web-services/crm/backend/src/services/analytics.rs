//! Counts for the screens: the analytics distributions, the overview of the first screen and the record counts of the admin page.
use std::collections::BTreeMap;

use sea_orm::{ColumnTrait, DatabaseConnection, EntityTrait, PaginatorTrait, QueryFilter, QueryOrder, QuerySelect};
use serde_json::{json, Value};

use super::leads::STAGES;
use crate::{api::ApiResult, models::_entities::{automation_rules, comments, contacts, customers, documents, finance_entries, leads, orders, price_books, products, projects, quotes, sellers, support_tickets, tasks, wiki_articles}};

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

async fn lead_statuses(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<String>> {
    Ok(leads::Entity::find().filter(leads::Column::WorkspaceId.eq(pid)).select_only().column(leads::Column::Status).into_tuple::<String>().all(db).await?)
}

pub async fn pipeline(db: &DatabaseConnection, pid: i64) -> ApiResult<Value> {
    let statuses = lead_statuses(db, pid).await?;
    Ok(json!({ "total": statuses.len(), "counts": count_values(statuses) }))
}

pub async fn tasks(db: &DatabaseConnection, pid: i64) -> ApiResult<Value> {
    let rows = tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).all(db).await?;
    Ok(json!({
        "total": rows.len(),
        "by_status": count_values(rows.iter().map(|t| t.status.clone())),
        "by_priority": count_values(rows.iter().map(|t| t.priority.clone())),
    }))
}

pub async fn overview(db: &DatabaseConnection, pid: i64) -> ApiResult<Value> {
    let statuses = lead_statuses(db, pid).await?;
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
    let task_statuses: Vec<String> = tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).select_only().column(tasks::Column::Status).into_tuple::<String>().all(db).await?;
    let ticket_statuses: Vec<String> = support_tickets::Entity::find().filter(support_tickets::Column::WorkspaceId.eq(pid)).select_only().column(support_tickets::Column::Status).into_tuple::<String>().all(db).await?;
    let recent = tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).order_by_desc(tasks::Column::Id).limit(6).all(db).await?;
    Ok(json!({
        "open_leads": open_leads,
        "open_tasks": task_statuses.iter().filter(|s| !is_closed(s)).count(),
        "contacts": contacts::Entity::find().filter(contacts::Column::WorkspaceId.eq(pid)).count(db).await?,
        "customers": customers::Entity::find().filter(customers::Column::WorkspaceId.eq(pid)).count(db).await?,
        "open_orders": orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).filter(orders::Column::Status.is_in(["new", "confirmed", "paid", "shipped"])).count(db).await?,
        "open_tickets": ticket_statuses.iter().filter(|s| !is_closed(s)).count(),
        "leads_by_status": by_status.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect::<Vec<_>>(),
        "recent_tasks": recent.iter().map(|t| json!({ "id": t.id.to_string(), "title": t.title, "status": t.status })).collect::<Vec<_>>(),
    }))
}

/// The record counts per collection of one workspace (the page "Workspace data").
pub async fn stats(db: &DatabaseConnection, pid: i64) -> ApiResult<Value> {
    let counts = [
        ("leads", "Leads", "/app/leads", leads::Entity::find().filter(leads::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("contacts", "Contacts", "/app/contacts", contacts::Entity::find().filter(contacts::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("customers", "Customers", "/app/customers", customers::Entity::find().filter(customers::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("orders", "Orders", "/app/orders", orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("sellers", "Sellers", "/app/sellers", sellers::Entity::find().filter(sellers::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("finance", "Finance entries", "/app/finance", finance_entries::Entity::find().filter(finance_entries::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("tasks", "Tasks", "/app/tasks", tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("products", "Products", "/app/inventory", products::Entity::find().filter(products::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("price_books", "Price books", "/app/price-books", price_books::Entity::find().filter(price_books::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("quotes", "Quotes", "/app/quotes", quotes::Entity::find().filter(quotes::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("documents", "Documents", "/app/documents", documents::Entity::find().filter(documents::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("tickets", "Support tickets", "/app/support", support_tickets::Entity::find().filter(support_tickets::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("rules", "Automation rules", "/app/automation", automation_rules::Entity::find().filter(automation_rules::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("articles", "Wiki articles", "/app/wiki", wiki_articles::Entity::find().filter(wiki_articles::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("comments", "Comments", "/app/comments", comments::Entity::find().filter(comments::Column::WorkspaceId.eq(pid)).count(db).await?),
        ("projects", "Projects", "/app/projects", projects::Entity::find().filter(projects::Column::WorkspaceId.eq(pid)).count(db).await?),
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
