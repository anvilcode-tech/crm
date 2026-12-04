//! Quotes (customer, lines, a total the server computes, a status) and the plain-text documents that may belong to a quote.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::util::{id_of, light_email, opt};
use crate::{api::{ApiError, ApiResult}, models::_entities::{documents, quotes}};

pub const QUOTE_STATUSES: [&str; 5] = ["Draft", "Sent", "Accepted", "Declined", "Expired"];
pub const DOCUMENT_STATUSES: [&str; 2] = ["Draft", "Final"];
const MAX_LINE_ITEMS: usize = 100;
const MAX_TEXT_LENGTH: usize = 20_000;
const MAX_QUANTITY: i64 = 1_000_000;
const MAX_SAFE_AMOUNT: i64 = 9_007_199_254_740_991;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct LineItem {
    pub description: String,
    pub quantity: i64,
    pub unit_price_minor: i64,
}

#[derive(Debug, Deserialize)]
pub struct QuoteInput {
    pub customer_name: String,
    pub customer_email: String,
    pub currency: String,
    pub line_items: Vec<LineItem>,
    pub valid_until: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct QuoteReplace {
    pub customer_name: String,
    pub customer_email: String,
    pub currency: String,
    pub line_items: Vec<LineItem>,
    pub valid_until: Option<String>,
    pub notes: Option<String>,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct QuotePatch {
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct DocumentCreate {
    pub quote_id: Option<String>,
    pub title: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct DocumentUpdate {
    pub title: String,
    pub content: String,
    pub status: String,
}

fn quote_view(m: &quotes::Model) -> Value {
    json!({
        "id": m.id.to_string(), "quote_number": m.quote_number, "customer_name": m.customer_name, "customer_email": m.customer_email, "currency": m.currency,
        "line_items": m.line_items, "total_minor": m.total_minor, "status": m.status, "valid_until": m.valid_until, "notes": m.notes,
    })
}

fn document_view(m: &documents::Model) -> Value {
    json!({ "id": m.id.to_string(), "quote_id": m.quote_id.map(|q| q.to_string()), "title": m.title, "content": m.content, "status": m.status })
}

struct Fields {
    customer_name: String,
    customer_email: String,
    currency: String,
    line_items: Vec<LineItem>,
    total_minor: i64,
    valid_until: Option<String>,
    notes: Option<String>,
}

#[allow(clippy::too_many_arguments)]
fn quote_fields(customer_name: &str, customer_email: &str, currency: &str, line_items: Vec<LineItem>, valid_until: Option<String>, notes: Option<String>) -> ApiResult<Fields> {
    let customer_name = customer_name.trim();
    let customer_email = customer_email.trim();
    let currency = currency.trim().to_ascii_uppercase();
    if customer_name.is_empty() || customer_name.len() > 200 {
        return Err(ApiError::bad_request("Customer name is required and must be at most 200 characters"));
    }
    if customer_email.len() > 320 || !light_email(customer_email) {
        return Err(ApiError::bad_request("A valid customer email address of at most 320 characters is required"));
    }
    if currency.len() != 3 || !currency.bytes().all(|b| b.is_ascii_uppercase()) {
        return Err(ApiError::bad_request("Currency must be a three-letter ISO currency code"));
    }
    let (line_items, total_minor) = validate_lines(line_items)?;
    let valid_until = opt(valid_until);
    if valid_until.as_ref().is_some_and(|v| v.len() > 100) {
        return Err(ApiError::bad_request("Quote validity text must be at most 100 characters"));
    }
    let notes = opt(notes);
    if notes.as_ref().is_some_and(|v| v.len() > 4_000) {
        return Err(ApiError::bad_request("Quote notes must be at most 4000 characters"));
    }
    Ok(Fields { customer_name: customer_name.to_string(), customer_email: customer_email.to_string(), currency, line_items, total_minor, valid_until, notes })
}

fn validate_lines(items: Vec<LineItem>) -> ApiResult<(Vec<LineItem>, i64)> {
    if items.is_empty() || items.len() > MAX_LINE_ITEMS {
        return Err(ApiError::bad_request(format!("A quote must contain between 1 and {MAX_LINE_ITEMS} line items")));
    }
    let mut total = 0_i64;
    let mut out = Vec::with_capacity(items.len());
    for mut item in items {
        item.description = item.description.trim().to_string();
        if item.description.is_empty() || item.description.len() > 500 {
            return Err(ApiError::bad_request("Each line item needs a description of at most 500 characters"));
        }
        if item.quantity <= 0 || item.quantity > MAX_QUANTITY {
            return Err(ApiError::bad_request(format!("Line item quantity must be between 1 and {MAX_QUANTITY}")));
        }
        if item.unit_price_minor < 0 || item.unit_price_minor > MAX_SAFE_AMOUNT {
            return Err(ApiError::bad_request("Line item price exceeds the supported amount"));
        }
        let line = item.unit_price_minor.checked_mul(item.quantity).ok_or_else(|| ApiError::bad_request("Quote total exceeds the supported amount"))?;
        total = total.checked_add(line).filter(|t| *t <= MAX_SAFE_AMOUNT).ok_or_else(|| ApiError::bad_request("Quote total exceeds the supported amount"))?;
        out.push(item);
    }
    Ok((out, total))
}

fn quote_status(status: &str) -> ApiResult<String> {
    let status = status.trim();
    if !QUOTE_STATUSES.contains(&status) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", QUOTE_STATUSES.join(", "))));
    }
    Ok(status.to_string())
}

async fn find_quote(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<quotes::Model> {
    quotes::Entity::find_by_id(id_of(id, "Quote")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Quote"))
}

pub async fn list_quotes(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(quotes::Entity::find().filter(quotes::Column::WorkspaceId.eq(pid)).order_by_asc(quotes::Column::Id).all(db).await?.iter().map(quote_view).collect())
}

pub async fn get_quote(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(quote_view(&find_quote(db, pid, id).await?))
}

/// `Q-` and the first 8 characters of a random id, upper case.
#[must_use]
pub fn new_quote_number() -> String {
    format!("Q-{}", uuid::Uuid::new_v4().simple().to_string()[..8].to_ascii_uppercase())
}

pub async fn create_quote(db: &DatabaseConnection, pid: i64, input: QuoteInput) -> ApiResult<Value> {
    let f = quote_fields(&input.customer_name, &input.customer_email, &input.currency, input.line_items, input.valid_until, input.notes)?;
    let row = quotes::ActiveModel { workspace_id: Set(pid),
        quote_number: Set(new_quote_number()),
        customer_name: Set(f.customer_name),
        customer_email: Set(f.customer_email),
        currency: Set(f.currency),
        line_items: Set(json!(f.line_items)),
        total_minor: Set(f.total_minor),
        status: Set("Draft".into()),
        valid_until: Set(f.valid_until),
        notes: Set(f.notes),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(quote_view(&row))
}

/// Replaces every editable field; the quote number is kept.
pub async fn replace_quote(db: &DatabaseConnection, pid: i64, id: &str, input: QuoteReplace) -> ApiResult<Value> {
    let status = quote_status(&input.status)?;
    let f = quote_fields(&input.customer_name, &input.customer_email, &input.currency, input.line_items, input.valid_until, input.notes)?;
    let mut am = find_quote(db, pid, id).await?.into_active_model();
    am.customer_name = Set(f.customer_name);
    am.customer_email = Set(f.customer_email);
    am.currency = Set(f.currency);
    am.line_items = Set(json!(f.line_items));
    am.total_minor = Set(f.total_minor);
    am.status = Set(status);
    am.valid_until = Set(f.valid_until);
    am.notes = Set(f.notes);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(quote_view(&am.update(db).await?))
}

pub async fn patch_quote(db: &DatabaseConnection, pid: i64, id: &str, input: QuotePatch) -> ApiResult<Value> {
    let status = quote_status(&input.status)?;
    let mut am = find_quote(db, pid, id).await?.into_active_model();
    am.status = Set(status);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(quote_view(&am.update(db).await?))
}

/// Refuses to delete a quote that still has documents attached to it.
pub async fn delete_quote(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_quote(db, pid, id).await?;
    if documents::Entity::find().filter(documents::Column::WorkspaceId.eq(pid)).filter(documents::Column::QuoteId.eq(row.id)).count(db).await? > 0 {
        return Err(ApiError::bad_request("Delete the documents linked to this quote first"));
    }
    quotes::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

// --- documents -------------------------------------------------------------------------------------------------------------------------------

fn title_and_content(title: &str, content: &str) -> ApiResult<(String, String)> {
    let (title, content) = (title.trim(), content.trim());
    if title.is_empty() || title.len() > 200 {
        return Err(ApiError::bad_request("Document title is required and must be at most 200 characters"));
    }
    if content.is_empty() || content.len() > MAX_TEXT_LENGTH {
        return Err(ApiError::bad_request(format!("Document content is required and must be at most {MAX_TEXT_LENGTH} characters")));
    }
    Ok((title.to_string(), content.to_string()))
}

async fn find_document(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<documents::Model> {
    documents::Entity::find_by_id(id_of(id, "Document")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Document"))
}

pub async fn list_documents(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(documents::Entity::find().filter(documents::Column::WorkspaceId.eq(pid)).order_by_asc(documents::Column::Id).all(db).await?.iter().map(document_view).collect())
}

pub async fn get_document(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(document_view(&find_document(db, pid, id).await?))
}

pub async fn create_document(db: &DatabaseConnection, pid: i64, input: DocumentCreate) -> ApiResult<Value> {
    let (title, content) = title_and_content(&input.title, &input.content)?;
    let quote_id = match opt(input.quote_id) {
        None => None,
        Some(id) => {
            let linked = match id.parse::<i64>() {
                Ok(n) => quotes::Entity::find_by_id(n).one(db).await?.filter(|r| r.workspace_id == pid),
                Err(_) => None,
            };
            Some(linked.ok_or_else(|| ApiError::bad_request("The linked quote does not exist"))?.id)
        }
    };
    let row = documents::ActiveModel { workspace_id: Set(pid), quote_id: Set(quote_id), title: Set(title), content: Set(content), status: Set("Draft".into()), ..Default::default() }.insert(db).await?;
    Ok(document_view(&row))
}

pub async fn update_document(db: &DatabaseConnection, pid: i64, id: &str, input: DocumentUpdate) -> ApiResult<Value> {
    let (title, content) = title_and_content(&input.title, &input.content)?;
    let status = input.status.trim();
    if !DOCUMENT_STATUSES.contains(&status) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", DOCUMENT_STATUSES.join(", "))));
    }
    let mut am = find_document(db, pid, id).await?.into_active_model();
    am.title = Set(title);
    am.content = Set(content);
    am.status = Set(status.to_string());
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(document_view(&am.update(db).await?))
}

pub async fn delete_document(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_document(db, pid, id).await?;
    documents::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(d: &str, q: i64, p: i64) -> LineItem {
        LineItem { description: d.into(), quantity: q, unit_price_minor: p }
    }

    #[test]
    fn the_total_is_the_sum_of_the_lines() {
        let (items, total) = validate_lines(vec![line(" Setup ", 2, 1_500), line("Support", 1, 250)]).unwrap();
        assert_eq!(total, 3_250);
        assert_eq!(items[0].description, "Setup");
    }

    #[test]
    fn lines_are_checked() {
        assert_eq!(validate_lines(vec![]).unwrap_err().error, "A quote must contain between 1 and 100 line items");
        assert_eq!(validate_lines(vec![line("", 1, 1)]).unwrap_err().error, "Each line item needs a description of at most 500 characters");
        assert_eq!(validate_lines(vec![line("a", 0, 1)]).unwrap_err().error, "Line item quantity must be between 1 and 1000000");
        assert_eq!(validate_lines(vec![line("a", 1_000_000, MAX_SAFE_AMOUNT)]).unwrap_err().error, "Quote total exceeds the supported amount");
    }

    #[test]
    fn a_quote_number_is_q_and_eight_upper_case_hex_characters() {
        let n = new_quote_number();
        assert!(n.starts_with("Q-") && n.len() == 10 && n[2..].chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()), "{n}");
    }

    #[test]
    fn the_quote_fields_are_normalized() {
        let f = quote_fields(" Ada ", " ada@example.com ", "usd", vec![line("x", 1, 100)], Some("  ".into()), Some(" note ".into())).unwrap();
        assert_eq!((f.customer_name.as_str(), f.currency.as_str(), f.valid_until, f.notes.as_deref()), ("Ada", "USD", None, Some("note")));
        assert_eq!(quote_fields("Ada", "nope", "USD", vec![line("x", 1, 1)], None, None).err().unwrap().error, "A valid customer email address of at most 320 characters is required");
        assert_eq!(quote_fields("Ada", "a@b.co", "US", vec![line("x", 1, 1)], None, None).err().unwrap().error, "Currency must be a three-letter ISO currency code");
    }
}
