//! Notes: the smallest AnvilCRM module that uses every part of the contract, meant to be copied as the start of a new one. One table, nothing but `anvilcrm-sdk`.
//!
//! | part of the contract | here |
//! | --- | --- |
//! | migrations | `notes` (`migrations/0001_notes.sql`) |
//! | workspace permissions | `notes.read`, `notes.write` (every role), `notes.delete` (owner, admin) |
//! | routes (`/api/notes`) | `GET /`, `POST /`, `PUT /{id}/pin`, `DELETE /{id}` |
//! | events out | `notes.created`, `notes.deleted` |
//! | events in | `contacts.created`: a note "Contact added: <name>" (people are a part of the core, so these events always come) |
//! | a counter | `notes` (reports, dashboards) |
//! | demo data | three notes in a new demo workspace (`POST /api/demo`) |
//! | admin permissions | `notes.notes.list`, `notes.notes.remove` |
//! | admin routes | `GET /admin/notes` (every workspace), `DELETE /admin/notes/{id}` |
use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub struct Notes;

#[async_trait]
impl Module for Notes {
    fn id(&self) -> &'static str {
        "notes"
    }
    fn label(&self) -> &'static str {
        "Notes"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_notes.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "notes.read", label: "See notes", default_roles: &Role::ALL },
            Permission { code: "notes.write", label: "Write and pin notes", default_roles: &Role::ALL },
            Permission { code: "notes.delete", label: "Delete notes", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn admin_permissions(&self) -> &'static [&'static str] {
        &["notes.notes.list", "notes.notes.remove"]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(
            Router::new()
                .route("/", get(list).post(create))
                .route("/{id}", delete(remove))
                .route("/{id}/pin", put(pin))
                .route("/admin/notes", get(admin_list))
                .route("/admin/notes/{id}", delete(admin_remove)),
        )
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "notes", label: "Notes", table: "notes" })]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        let notes = [("Call the supplier on Friday", true, "manual"), ("Prepare the quarterly report", false, "manual"), ("Contact added: Ada Lovelace", false, "event")];
        for (body, pinned, source) in notes {
            sqlx::query("INSERT INTO notes (workspace_id, author_id, body, pinned, source) VALUES ($1, $2, $3, $4, $5)")
                .bind(demo.workspace_id)
                .bind(demo.owner_id)
                .bind(body)
                .bind(pinned)
                .bind(source)
                .execute(&mut *tx)
                .await?;
        }
        Ok(())
    }
    fn subscribes(&self) -> &'static [&'static str] {
        &["contacts.created"]
    }
    async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> {
        let (Some(ws), Some(name)) = (e.workspace_id, e.payload.get("name").and_then(Value::as_str)) else { return Ok(()) };
        sqlx::query("INSERT INTO notes (workspace_id, author_id, body, source) VALUES ($1, $2, $3, 'event')")
            .bind(ws)
            .bind(e.actor_id)
            .bind(format!("Contact added: {name}"))
            .execute(&state.db)
            .await?;
        Ok(())
    }
}

#[derive(Serialize, sqlx::FromRow)]
struct Note {
    id: Uuid,
    body: String,
    pinned: bool,
    source: String,
    author: Option<String>,
    created_at: DateTime<Utc>,
}

const SELECT: &str = "SELECT n.id, n.body, n.pinned, n.source, u.name AS author, n.created_at FROM notes n LEFT JOIN users u ON u.id = n.author_id";

/// Pinned first, then the newest; the latest 100.
async fn list(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Note>>> {
    s.require("notes.read")?;
    let sql = format!("{SELECT} WHERE n.workspace_id = $1 ORDER BY n.pinned DESC, n.created_at DESC LIMIT 100");
    Ok(Json(sqlx::query_as(&sql).bind(s.workspace_id).fetch_all(&state.db).await?))
}

#[derive(Deserialize)]
struct NewNote {
    body: String,
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<NewNote>) -> ApiResult<Response> {
    s.require("notes.write")?;
    let body = b.body.trim();
    if body.is_empty() || body.chars().count() > 2000 {
        return Err(ApiError::bad_request("A note is 1 to 2000 characters"));
    }
    let mut tx = state.db.begin().await?;
    let id: Uuid = sqlx::query_scalar("INSERT INTO notes (workspace_id, author_id, body) VALUES ($1, $2, $3) RETURNING id")
        .bind(s.workspace_id)
        .bind(s.viewer.id)
        .bind(body)
        .fetch_one(&mut *tx)
        .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "notes.created", json!({ "id": id })).await?;
    tx.commit().await?;
    let note: Note = sqlx::query_as(&format!("{SELECT} WHERE n.id = $1")).bind(id).fetch_one(&state.db).await?;
    Ok((StatusCode::CREATED, Json(note)).into_response())
}

#[derive(Deserialize)]
struct PinInput {
    pinned: bool,
}

async fn pin(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<PinInput>) -> ApiResult<StatusCode> {
    s.require("notes.write")?;
    let done = sqlx::query("UPDATE notes SET pinned = $3 WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).bind(b.pinned).execute(&state.db).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Note"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("notes.delete")?;
    let mut tx = state.db.begin().await?;
    let done = sqlx::query("DELETE FROM notes WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).execute(&mut *tx).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Note"));
    }
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "notes.deleted", json!({ "id": id })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- the admin of the installation: every workspace, checked by the admin permissions instead of a workspace role ----------------------------------------
#[derive(Serialize, sqlx::FromRow)]
struct AdminNote {
    id: Uuid,
    workspace: String,
    body: String,
    source: String,
    author: Option<String>,
    created_at: DateTime<Utc>,
}

/// The latest 200 notes of the installation, `{ total, items }` like the lists of the shared admin.
async fn admin_list(State(state): State<AppState>, admin: Admin) -> ApiResult<Json<Value>> {
    admin.require("notes.notes.list")?;
    let items: Vec<AdminNote> = sqlx::query_as(
        "SELECT n.id, w.name AS workspace, n.body, n.source, u.email AS author, n.created_at
         FROM notes n JOIN workspaces w ON w.id = n.workspace_id LEFT JOIN users u ON u.id = n.author_id ORDER BY n.created_at DESC LIMIT 200",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(json!({ "total": items.len(), "items": items })))
}

async fn admin_remove(State(state): State<AppState>, admin: Admin, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    admin.require("notes.notes.remove")?;
    let done = sqlx::query("DELETE FROM notes WHERE id = $1").bind(id).execute(&state.db).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::new(StatusCode::NOT_FOUND, format!("not found: note {id}")));
    }
    Ok(StatusCode::NO_CONTENT)
}
