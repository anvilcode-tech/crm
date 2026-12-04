//! Leads: the identity of a lead, its stage, the qualification score and the reason a closed lead (Won, Lost) carries.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, iso, opt, text};
use crate::{api::{ApiError, ApiResult}, models::_entities::leads};

pub const STAGES: [&str; 6] = ["New", "Qualified", "Proposal", "Negotiation", "Won", "Lost"];
const WHAT: &str = "Lead";

#[derive(Debug, Deserialize)]
pub struct CreateInput {
    pub name: String,
    pub company: String,
    pub email: String,
    pub phone: Option<String>,
    pub owner: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ReplaceInput {
    pub name: String,
    pub company: String,
    pub email: String,
    pub status: String,
    pub qualification_score: i64,
    pub outcome_reason: Option<String>,
    /// missing = stays as it is
    pub phone: Option<String>,
    pub owner: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct PatchInput {
    pub status: String,
    pub qualification_score: i64,
    pub outcome_reason: Option<String>,
}

#[must_use]
pub fn view(m: &leads::Model) -> Value {
    json!({ "id": m.id.to_string(), "name": m.name, "company": m.company, "email": m.email, "status": m.status, "qualification_score": m.qualification_score, "outcome_reason": m.outcome_reason,
        "phone": m.phone, "source": m.source, "owner": m.owner, "note": m.note, "created_at": iso(m.created_at) })
}

/// Name and company are required, and a way to answer: an address, or (a lead of a site form) at least a phone.
fn identity(name: &str, company: &str, email: &str, phone: &str) -> ApiResult<(String, String, String)> {
    let (name, company, email) = (name.trim(), company.trim(), email.trim());
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    if company.is_empty() {
        return Err(ApiError::bad_request("Company is required"));
    }
    if !(email.is_empty() && !phone.is_empty()) && (!email.contains('@') || email.starts_with('@') || email.ends_with('@')) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    Ok((name.to_string(), company.to_string(), email.to_string()))
}

fn extras(phone: String, owner: String, note: String) -> ApiResult<(String, String, String)> {
    if phone.chars().count() > 40 {
        return Err(ApiError::bad_request("Phone must be 40 characters or fewer"));
    }
    if owner.chars().count() > 200 {
        return Err(ApiError::bad_request("Owner must be 200 characters or fewer"));
    }
    if note.chars().count() > 10_000 {
        return Err(ApiError::bad_request("Note must be 10000 characters or fewer"));
    }
    Ok((phone, owner, note))
}

/// Validates status, score and reason; the reason is kept only for Won or Lost (and then it is required).
pub fn outcome(status: &str, score: i64, reason: Option<String>) -> ApiResult<(String, i32, Option<String>)> {
    let status = status.trim();
    if !STAGES.contains(&status) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", STAGES.join(", "))));
    }
    if !(0..=100).contains(&score) {
        return Err(ApiError::bad_request("Qualification score must be between 0 and 100"));
    }
    let reason = opt(reason);
    let closed = matches!(status, "Won" | "Lost");
    if closed && reason.is_none() {
        return Err(ApiError::bad_request("A reason is required for Won or Lost leads"));
    }
    Ok((status.to_string(), score as i32, if closed { reason } else { None }))
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(leads::Entity::find().filter(leads::Column::WorkspaceId.eq(pid)).order_by_asc(leads::Column::Id).all(db).await?.iter().map(view).collect())
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<leads::Model> {
    leads::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: CreateInput) -> ApiResult<Value> {
    let (phone, owner, note) = extras(text(input.phone), text(input.owner), text(input.note))?;
    let (name, company, email) = identity(&input.name, &input.company, &input.email, &phone)?;
    let row = leads::ActiveModel { phone: Set(phone), owner: Set(owner), note: Set(note), workspace_id: Set(pid), name: Set(name), company: Set(company), email: Set(email), status: Set("New".into()), qualification_score: Set(0), ..Default::default() }.insert(db).await?;
    Ok(view(&row))
}

pub async fn replace(db: &DatabaseConnection, pid: i64, id: &str, input: ReplaceInput) -> ApiResult<Value> {
    let (status, score, reason) = outcome(&input.status, input.qualification_score, input.outcome_reason)?;
    let row = find(db, pid, id).await?;
    let keep = |v: Option<String>, old: &str| v.map_or_else(|| old.to_string(), |v| v.trim().to_string());
    let (phone, owner, note) = extras(keep(input.phone, &row.phone), keep(input.owner, &row.owner), keep(input.note, &row.note))?;
    let (name, company, email) = identity(&input.name, &input.company, &input.email, &phone)?;
    let mut am = row.into_active_model();
    am.phone = Set(phone);
    am.owner = Set(owner);
    am.note = Set(note);
    am.name = Set(name);
    am.company = Set(company);
    am.email = Set(email);
    am.status = Set(status);
    am.qualification_score = Set(score);
    am.outcome_reason = Set(reason);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn patch(db: &DatabaseConnection, pid: i64, id: &str, input: PatchInput) -> ApiResult<Value> {
    let (status, score, reason) = outcome(&input.status, input.qualification_score, input.outcome_reason)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.status = Set(status);
    am.qualification_score = Set(score);
    am.outcome_reason = Set(reason);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    leads::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_closed_lead_needs_a_reason_and_an_open_one_drops_it() {
        assert_eq!(outcome("Won", 90, None).unwrap_err().error, "A reason is required for Won or Lost leads");
        assert_eq!(outcome("Lost", 10, Some("  ".into())).unwrap_err().error, "A reason is required for Won or Lost leads");
        assert_eq!(outcome("Won", 90, Some(" big deal ".into())).unwrap(), ("Won".into(), 90, Some("big deal".into())));
        assert_eq!(outcome("New", 5, Some("ignored".into())).unwrap(), ("New".into(), 5, None));
    }

    #[test]
    fn status_and_score_are_checked() {
        assert_eq!(outcome("Maybe", 5, None).unwrap_err().error, "Status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost");
        assert_eq!(outcome("New", 101, None).unwrap_err().error, "Qualification score must be between 0 and 100");
        assert_eq!(outcome("New", -1, None).unwrap_err().error, "Qualification score must be between 0 and 100");
    }

    #[test]
    fn the_identity_is_trimmed_and_checked() {
        assert_eq!(identity(" Ada ", " Acme ", " a@b.c ", "").unwrap(), ("Ada".into(), "Acme".into(), "a@b.c".into()));
        assert_eq!(identity("", "x", "a@b", "").unwrap_err().error, "Name is required");
        assert_eq!(identity("a", " ", "a@b", "").unwrap_err().error, "Company is required");
        assert_eq!(identity("a", "b", "@b", "").unwrap_err().error, "A valid email address is required");
        assert_eq!(identity("a", "b", "", "").unwrap_err().error, "A valid email address is required");
        assert_eq!(identity("a", "b", "", "+7 900 000-00-00").unwrap(), ("a".into(), "b".into(), String::new()));
    }
}
