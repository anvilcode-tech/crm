//! Tasks, the timer of a task and its private reminders.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, now_secs, opt, ymd};
use crate::{api::{ApiError, ApiResult}, models::_entities::{task_reminders, task_time_entries, tasks}};

pub const PRIORITIES: [&str; 3] = ["low", "medium", "high"];
pub const STATUSES: [&str; 3] = ["todo", "in_progress", "done"];
const WHAT: &str = "Task";

#[derive(Debug, Deserialize)]
pub struct CreateInput {
    pub title: String,
    pub description: Option<String>,
    pub due_date: Option<String>,
    pub priority: String,
    pub assignee: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ReplaceInput {
    pub title: String,
    pub description: Option<String>,
    pub due_date: Option<String>,
    pub priority: String,
    pub assignee: Option<String>,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct PatchInput {
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct ReminderInput {
    pub message: String,
}

#[must_use]
pub fn view(m: &tasks::Model) -> Value {
    json!({
        "id": m.id.to_string(), "title": m.title, "description": m.description, "due_date": m.due_date.map(|d| d.format("%Y-%m-%d").to_string()),
        "priority": m.priority, "assignee": m.assignee, "status": m.status,
    })
}

fn title_and_priority(title: &str, priority: &str) -> ApiResult<(String, String)> {
    let title = title.trim();
    if title.is_empty() {
        return Err(ApiError::bad_request("Title is required"));
    }
    let priority = priority.trim().to_ascii_lowercase();
    if !PRIORITIES.contains(&priority.as_str()) {
        return Err(ApiError::bad_request(format!("Priority must be one of: {}", PRIORITIES.join(", "))));
    }
    Ok((title.to_string(), priority))
}

fn status_of(status: &str) -> ApiResult<String> {
    let status = status.trim().to_ascii_lowercase();
    if !STATUSES.contains(&status.as_str()) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", STATUSES.join(", "))));
    }
    Ok(status)
}

fn due(v: Option<String>) -> ApiResult<Option<chrono::NaiveDate>> {
    match opt(v) {
        None => Ok(None),
        Some(d) => ymd(&d).map(Some).ok_or_else(|| ApiError::bad_request("Due date must be YYYY-MM-DD")),
    }
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).order_by_asc(tasks::Column::Id).all(db).await?.iter().map(view).collect())
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<tasks::Model> {
    tasks::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: CreateInput) -> ApiResult<Value> {
    let (title, priority) = title_and_priority(&input.title, &input.priority)?;
    let due_date = due(input.due_date)?;
    let row = tasks::ActiveModel { workspace_id: Set(pid), title: Set(title), description: Set(opt(input.description)), due_date: Set(due_date), priority: Set(priority), assignee: Set(opt(input.assignee)), status: Set("todo".into()), ..Default::default() }.insert(db).await?;
    Ok(view(&row))
}

pub async fn replace(db: &DatabaseConnection, pid: i64, id: &str, input: ReplaceInput) -> ApiResult<Value> {
    let (title, priority) = title_and_priority(&input.title, &input.priority)?;
    let status = status_of(&input.status)?;
    let due_date = due(input.due_date)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.title = Set(title);
    am.description = Set(opt(input.description));
    am.due_date = Set(due_date);
    am.priority = Set(priority);
    am.assignee = Set(opt(input.assignee));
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
    tasks::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

// --- time tracking ---------------------------------------------------------------------------------------------------------------------------

fn entry_view(m: &task_time_entries::Model, now: i64) -> Value {
    let end = m.stopped_at.unwrap_or(now);
    json!({ "id": m.id.to_string(), "task_id": m.task_id.to_string(), "started_at": m.started_at, "stopped_at": m.stopped_at, "duration_seconds": (end - m.started_at).max(0) })
}

async fn running(db: &DatabaseConnection, _pid: i64, task_id: i64) -> ApiResult<Option<task_time_entries::Model>> {
    Ok(task_time_entries::Entity::find().filter(task_time_entries::Column::TaskId.eq(task_id)).filter(task_time_entries::Column::StoppedAt.is_null()).one(db).await?)
}

pub async fn time_entries(db: &DatabaseConnection, pid: i64, task_id: &str) -> ApiResult<Vec<Value>> {
    let task = find(db, pid, task_id).await?;
    let now = now_secs();
    let rows = task_time_entries::Entity::find().filter(task_time_entries::Column::TaskId.eq(task.id)).order_by_asc(task_time_entries::Column::StartedAt).order_by_asc(task_time_entries::Column::Id).all(db).await?;
    Ok(rows.iter().map(|r| entry_view(r, now)).collect())
}

/// Starts the timer; one that is already running is returned as it is.
pub async fn start_timer(db: &DatabaseConnection, pid: i64, task_id: &str) -> ApiResult<Value> {
    let task = find(db, pid, task_id).await?;
    if let Some(r) = running(db, pid, task.id).await? {
        return Ok(entry_view(&r, now_secs()));
    }
    let now = now_secs();
    let row = task_time_entries::ActiveModel { task_id: Set(task.id), started_at: Set(now), ..Default::default() }.insert(db).await?;
    Ok(entry_view(&row, now))
}

pub async fn stop_timer(db: &DatabaseConnection, pid: i64, task_id: &str) -> ApiResult<Value> {
    let task = find(db, pid, task_id).await?;
    let active = running(db, pid, task.id).await?.ok_or_else(|| ApiError::new(axum::http::StatusCode::NOT_FOUND, "No running timer for this task"))?;
    let stopped = now_secs().max(active.started_at);
    let mut am = active.into_active_model();
    am.stopped_at = Set(Some(stopped));
    let row = am.update(db).await?;
    Ok(entry_view(&row, stopped))
}

// --- reminders --------------------------------------------------------------------------------------------------------------------------------

fn reminder_view(m: &task_reminders::Model) -> Value {
    json!({ "id": m.id.to_string(), "task_id": m.task_id.to_string(), "message": m.message, "created_at": m.created_at, "dismissed_at": m.dismissed_at })
}

/// The active reminders of a task (the dismissed ones are not listed).
pub async fn reminders(db: &DatabaseConnection, pid: i64, task_id: &str) -> ApiResult<Vec<Value>> {
    let task = find(db, pid, task_id).await?;
    let rows = task_reminders::Entity::find().filter(task_reminders::Column::TaskId.eq(task.id)).filter(task_reminders::Column::DismissedAt.is_null()).order_by_asc(task_reminders::Column::CreatedAt).order_by_asc(task_reminders::Column::Id).all(db).await?;
    Ok(rows.iter().map(reminder_view).collect())
}

pub async fn add_reminder(db: &DatabaseConnection, pid: i64, task_id: &str, input: ReminderInput) -> ApiResult<Value> {
    let message = input.message.trim().to_string();
    if message.is_empty() {
        return Err(ApiError::bad_request("Reminder message is required"));
    }
    let task = find(db, pid, task_id).await?;
    let row = task_reminders::ActiveModel { task_id: Set(task.id), message: Set(message), created_at: Set(now_secs()), ..Default::default() }.insert(db).await?;
    Ok(reminder_view(&row))
}

/// Dismisses a reminder; a dismissed one is returned as it is.
pub async fn dismiss_reminder(db: &DatabaseConnection, pid: i64, task_id: &str, reminder_id: &str) -> ApiResult<Value> {
    let task = find(db, pid, task_id).await?;
    let row = task_reminders::Entity::find_by_id(id_of(reminder_id, "Reminder")?).one(db).await?.filter(|r| r.task_id == task.id).ok_or_else(|| ApiError::missing("Reminder"))?;
    if row.dismissed_at.is_some() {
        return Ok(reminder_view(&row));
    }
    let mut am = row.into_active_model();
    am.dismissed_at = Set(Some(now_secs()));
    Ok(reminder_view(&am.update(db).await?))
}
