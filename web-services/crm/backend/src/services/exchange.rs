//! Import and export of a workspace. The import takes rows the cabinet has read from a CSV file (it knows the columns of the file, the person has matched them to ours); the export
//! gives everything: one JSON file with all the tables and the history of the leads, or one table as CSV.
use std::collections::HashSet;

use sea_orm::{DatabaseConnection, TransactionTrait};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::{integrations::digits, leads::STAGES, sql::{self, s}, util::{valid_email, ymd}, workspaces::Scope};
use crate::api::{ApiError, ApiResult};

pub const MAX_ROWS: usize = 5000;

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Row {
    pub name: String,
    pub company: String,
    pub email: String,
    pub phone: String,
    pub title: String,
    pub status: String,
    pub owner: String,
    pub note: String,
    /// YYYY-MM-DD: when it was made in the old system
    pub created: String,
}

#[derive(Debug, Deserialize)]
pub struct Input {
    pub rows: Vec<Row>,
}

fn cut(v: &str, max: usize) -> String {
    v.trim().chars().take(max).collect()
}

/// `POST /import/leads|contacts|customers`: what is wrong or already there is skipped and named, the rest is saved together. The rules do not answer an import.
pub async fn import(db: &DatabaseConnection, scope: &Scope, kind: &str, input: Input) -> ApiResult<Value> {
    scope.require_manager()?;
    if !["leads", "contacts", "customers"].contains(&kind) {
        return Err(ApiError::not_found());
    }
    if input.rows.is_empty() {
        return Err(ApiError::bad_request("The file has no rows"));
    }
    if input.rows.len() > MAX_ROWS {
        return Err(ApiError::bad_request("A file can have 5000 rows at most"));
    }
    let pid = scope.pid;
    let tx = db.begin().await?;
    sql::run(&tx, "SELECT set_config('crm.quiet', '1', true)", vec![]).await?;
    let mut seen: HashSet<String> = HashSet::new();
    let phone = if kind == "contacts" { "''" } else { "phone" };
    for r in sql::rows(&tx, &format!("SELECT name, email, {phone} AS phone FROM {kind} WHERE workspace_id = $1"), vec![pid.into()]).await? {
        seen.extend(keys(kind, s(&r, "name"), s(&r, "email"), s(&r, "phone")));
    }
    let (mut created, mut skipped) = (0, Vec::new());
    for (i, r) in input.rows.iter().enumerate() {
        match check(kind, r, &seen) {
            Err(why) => skipped.push(json!({ "row": i + 1, "name": cut(&r.name, 100), "reason": why })),
            Ok(mine) => {
                insert(&tx, pid, kind, r).await?;
                seen.extend(mine);
                created += 1;
            }
        }
    }
    tx.commit().await?;
    Ok(json!({ "created": created, "skipped": skipped }))
}

/// What makes two records the same: the address and the phone; a customer has also its name.
fn keys(kind: &str, name: &str, email: &str, phone: &str) -> Vec<String> {
    let mut out = Vec::new();
    if !email.trim().is_empty() {
        out.push(format!("e:{}", email.trim().to_lowercase()));
    }
    if !digits(phone).is_empty() {
        out.push(format!("p:{}", digits(phone)));
    }
    if kind == "customers" && !name.trim().is_empty() {
        out.push(format!("n:{}", name.trim().to_lowercase()));
    }
    out
}

fn check(kind: &str, r: &Row, seen: &HashSet<String>) -> Result<Vec<String>, &'static str> {
    if r.name.trim().is_empty() {
        return Err("No name");
    }
    if !r.email.trim().is_empty() && !valid_email(r.email.trim()) {
        return Err("The e-mail is wrong");
    }
    if kind == "contacts" && r.email.trim().is_empty() {
        return Err("No e-mail");
    }
    if kind == "leads" && r.email.trim().is_empty() && r.phone.trim().is_empty() {
        return Err("No phone and no e-mail");
    }
    if kind == "leads" && !r.status.trim().is_empty() && !STAGES.contains(&r.status.trim()) {
        return Err("Unknown stage");
    }
    if !r.created.trim().is_empty() && ymd(&r.created).is_none() {
        return Err("The date is wrong");
    }
    let mine = keys(kind, &r.name, &r.email, &r.phone);
    if mine.iter().any(|k| seen.contains(k)) {
        return Err("Already there");
    }
    Ok(mine)
}

async fn insert<C: sea_orm::ConnectionTrait>(tx: &C, pid: i64, kind: &str, r: &Row) -> ApiResult<()> {
    let name = cut(&r.name, 200);
    let created = ymd(&r.created).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default();
    let (email, phone) = (r.email.trim().to_string(), cut(&r.phone, 40));
    let (query, args): (&str, Vec<sea_orm::Value>) = match kind {
        "leads" => {
            let status = if r.status.trim().is_empty() { "New" } else { r.status.trim() };
            let company = if r.company.trim().is_empty() { name.clone() } else { cut(&r.company, 200) };
            (
                "INSERT INTO leads (workspace_id, name, company, email, phone, status, owner, note, source, outcome_reason, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'import', CASE WHEN $6 IN ('Won', 'Lost') THEN 'Import' END, coalesce(nullif($9, '')::timestamptz, now()))",
                vec![pid.into(), name.into(), company.into(), email.into(), phone.into(), status.into(), cut(&r.owner, 200).into(), cut(&r.note, 10_000).into(), created.into()],
            )
        }
        "contacts" => (
            "INSERT INTO contacts (workspace_id, name, email, company, title, created_at) VALUES ($1, $2, $3, $4, $5, coalesce(nullif($6, '')::timestamptz, now()))",
            vec![pid.into(), name.into(), email.into(), cut(&r.company, 200).into(), cut(&r.title, 200).into(), created.into()],
        ),
        _ => (
            "INSERT INTO customers (workspace_id, name, email, phone, notes, created_at) VALUES ($1, $2, $3, $4, $5, coalesce(nullif($6, '')::timestamptz, now()))",
            vec![pid.into(), name.into(), email.into(), phone.into(), cut(&r.note, 10_000).into(), created.into()],
        ),
    };
    sql::run(tx, query, args).await?;
    Ok(())
}

/// The tables of the export and the order of the JSON file. The secrets of the integrations are not in it.
const TABLES: [&str; 20] = [
    "leads", "contacts", "customers", "sellers", "orders", "finance_entries", "projects", "project_features", "tasks", "products", "price_books", "quotes", "documents", "support_tickets",
    "automation_rules", "automation_runs", "comments", "wiki_articles", "departments", "positions",
];
/// The tables that belong to a row of another one.
const PARTS: [(&str, &str, &str); 3] = [("customer_contacts", "customers", "customer_id"), ("task_time_entries", "tasks", "task_id"), ("task_reminders", "tasks", "task_id")];

/// `GET /export`: the whole workspace as one JSON document.
pub async fn export(db: &DatabaseConnection, scope: &Scope) -> ApiResult<Value> {
    scope.require_manager()?;
    let pid = scope.pid;
    let mut out = Map::new();
    out.insert("format".into(), json!("anvilcode-crm/1"));
    out.insert("exported_at".into(), json!(super::util::iso(chrono::Utc::now())));
    out.insert("workspace".into(), json!({ "name": scope.workspace.name, "description": scope.workspace.description, "currency": scope.workspace.currency }));
    // one picture of the data, whatever is saved meanwhile
    let tx = db.begin_with_config(Some(sea_orm::IsolationLevel::RepeatableRead), Some(sea_orm::AccessMode::ReadOnly)).await?;
    for t in TABLES {
        out.insert(t.into(), Value::Array(sql::rows(&tx, &format!("SELECT * FROM {t} WHERE workspace_id = $1 ORDER BY id"), vec![pid.into()]).await?));
    }
    for (t, parent, key) in PARTS {
        out.insert(t.into(), Value::Array(sql::rows(&tx, &format!("SELECT t.* FROM {t} t JOIN {parent} p ON p.id = t.{key} WHERE p.workspace_id = $1 ORDER BY t.id"), vec![pid.into()]).await?));
    }
    out.insert("lead_history".into(), Value::Array(sql::rows(&tx, "SELECT created_at, kind, lead_id, before, after FROM crm_events WHERE workspace_id = $1 ORDER BY id", vec![pid.into()]).await?));
    out.insert("members".into(), Value::Array(sql::rows(&tx, "SELECT u.name, u.email, m.role FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 ORDER BY m.id", vec![pid.into()]).await?));
    tx.commit().await?;
    Ok(Value::Object(out))
}

/// The columns of a CSV file.
fn columns(kind: &str) -> Option<&'static [&'static str]> {
    Some(match kind {
        "leads" => &["id", "name", "company", "email", "phone", "status", "qualification_score", "outcome_reason", "source", "owner", "note", "created_at", "updated_at"],
        "contacts" => &["id", "name", "email", "company", "title", "created_at", "updated_at"],
        "customers" => &["id", "name", "industry", "website", "email", "phone", "notes", "created_at", "updated_at"],
        "tasks" => &["id", "title", "description", "due_date", "priority", "assignee", "status", "created_at", "updated_at"],
        "lead-history" => &["created_at", "kind", "lead_id", "lead", "stage_before", "stage_after", "owner_after"],
        _ => return None,
    })
}

/// `GET /export/{kind}` as CSV (`,`, quoted where needed, with the mark that makes Excel read UTF-8).
pub async fn csv(db: &DatabaseConnection, scope: &Scope, kind: &str) -> ApiResult<String> {
    scope.require_manager()?;
    let cols = columns(kind).ok_or_else(ApiError::not_found)?;
    let query = if kind == "lead-history" {
        "SELECT created_at, kind, lead_id, after->>'name' AS lead, before->>'status' AS stage_before, after->>'status' AS stage_after, after->>'owner' AS owner_after FROM crm_events WHERE workspace_id = $1 ORDER BY id".to_string()
    } else {
        format!("SELECT * FROM {kind} WHERE workspace_id = $1 ORDER BY id")
    };
    let rows = sql::rows(db, &query, vec![scope.pid.into()]).await?;
    let mut out = format!("\u{feff}{}\r\n", cols.join(","));
    for r in &rows {
        let line: Vec<String> = cols.iter().map(|c| cell(&r[*c])).collect();
        out.push_str(&line.join(","));
        out.push_str("\r\n");
    }
    Ok(out)
}

/// A value as a CSV field. A text that a spreadsheet would run as a formula gets an apostrophe; a phone (`+7 900 ...`) stays as it is.
fn cell(v: &Value) -> String {
    let text = match v {
        Value::Null => return String::new(),
        Value::String(t) => {
            let phone = t.starts_with('+') && t.chars().skip(1).all(|c| c.is_ascii_digit() || " ()-".contains(c));
            if t.starts_with(['=', '+', '-', '@', '\t', '\r']) && !phone { format!("'{t}") } else { t.clone() }
        }
        other => other.to_string(),
    };
    if text.contains([',', '"', '\n', '\r']) { format!("\"{}\"", text.replace('"', "\"\"")) } else { text }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_field_is_quoted_and_a_formula_is_not_run() {
        assert_eq!(cell(&json!("a \"b\", c")), "\"a \"\"b\"\", c\"");
        assert_eq!(cell(&json!("=HYPERLINK(1)")), "'=HYPERLINK(1)");
        assert_eq!(cell(&json!("+7 (900) 000-00-00")), "+7 (900) 000-00-00");
        assert_eq!(cell(&json!("+1+cmd")), "'+1+cmd");
        assert_eq!((cell(&json!(5)), cell(&Value::Null)), ("5".into(), String::new()));
    }

    #[test]
    fn a_row_is_checked_and_compared_with_what_is_there() {
        let seen: HashSet<String> = keys("leads", "Ada", "ada@example.com", "8 900 000-00-00").into_iter().collect();
        let row = |name: &str, email: &str, phone: &str| Row { name: name.into(), email: email.into(), phone: phone.into(), ..Default::default() };
        assert_eq!(check("leads", &row("", "a@b.cd", ""), &seen).unwrap_err(), "No name");
        assert_eq!(check("leads", &row("Bo", "", ""), &seen).unwrap_err(), "No phone and no e-mail");
        assert_eq!(check("leads", &row("Bo", "ADA@example.com", ""), &seen).unwrap_err(), "Already there");
        assert_eq!(check("leads", &row("Bo", "", "+79000000000"), &seen).unwrap_err(), "Already there");
        assert_eq!(check("contacts", &row("Bo", "", "1"), &seen).unwrap_err(), "No e-mail");
        assert!(check("leads", &row("Bo", "bo@example.com", ""), &seen).is_ok());
    }
}
