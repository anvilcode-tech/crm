//! The support desk: tickets with a priority and a status.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::id_of;
use crate::{api::{ApiError, ApiResult}, models::_entities::support_tickets};

pub const PRIORITIES: [&str; 3] = ["low", "medium", "high"];
pub const STATUSES: [&str; 4] = ["open", "in_progress", "resolved", "closed"];
const MAX_TITLE_CHARS: usize = 120;
const MAX_DESCRIPTION_CHARS: usize = 10_000;
const WHAT: &str = "Support ticket";

#[derive(Debug, Deserialize)]
pub struct CreateInput {
    pub title: String,
    pub description: String,
    pub priority: String,
}

#[derive(Debug, Deserialize)]
pub struct ReplaceInput {
    pub title: String,
    pub description: String,
    pub priority: String,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct PatchInput {
    pub status: String,
}

fn view(m: &support_tickets::Model) -> Value {
    json!({ "id": m.id.to_string(), "title": m.title, "description": m.description, "priority": m.priority, "status": m.status })
}

fn fields(title: &str, description: &str, priority: &str) -> ApiResult<(String, String, String)> {
    let title = title.trim();
    if title.is_empty() {
        return Err(ApiError::bad_request("Title is required"));
    }
    if title.chars().count() > MAX_TITLE_CHARS {
        return Err(ApiError::bad_request(format!("Title must be no longer than {MAX_TITLE_CHARS} characters")));
    }
    let description = description.trim();
    if description.is_empty() {
        return Err(ApiError::bad_request("Description is required"));
    }
    if description.chars().count() > MAX_DESCRIPTION_CHARS {
        return Err(ApiError::bad_request(format!("Description must be no longer than {MAX_DESCRIPTION_CHARS} characters")));
    }
    let priority = priority.trim().to_ascii_lowercase();
    if !PRIORITIES.contains(&priority.as_str()) {
        return Err(ApiError::bad_request(format!("Priority must be one of: {}", PRIORITIES.join(", "))));
    }
    Ok((title.to_string(), description.to_string(), priority))
}

fn status_of(status: &str) -> ApiResult<String> {
    let status = status.trim().to_ascii_lowercase();
    if !STATUSES.contains(&status.as_str()) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", STATUSES.join(", "))));
    }
    Ok(status)
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<support_tickets::Model> {
    support_tickets::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(support_tickets::Entity::find().filter(support_tickets::Column::WorkspaceId.eq(pid)).order_by_asc(support_tickets::Column::Id).all(db).await?.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: CreateInput) -> ApiResult<Value> {
    let (title, description, priority) = fields(&input.title, &input.description, &input.priority)?;
    Ok(view(&support_tickets::ActiveModel { workspace_id: Set(pid), title: Set(title), description: Set(description), priority: Set(priority), status: Set("open".into()), ..Default::default() }.insert(db).await?))
}

pub async fn replace(db: &DatabaseConnection, pid: i64, id: &str, input: ReplaceInput) -> ApiResult<Value> {
    let (title, description, priority) = fields(&input.title, &input.description, &input.priority)?;
    let status = status_of(&input.status)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.title = Set(title);
    am.description = Set(description);
    am.priority = Set(priority);
    am.status = Set(status);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn patch(db: &DatabaseConnection, pid: i64, id: &str, input: PatchInput) -> ApiResult<Value> {
    let status = status_of(&input.status)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.status = Set(status);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    support_tickets::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}
