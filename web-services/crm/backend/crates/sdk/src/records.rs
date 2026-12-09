//! The record registry: a module declares its kinds of records once ([`crate::Module::record_kinds`]); every other module can then link to a record as a
//! `(kind, id)` pair, show its name and open it, without knowing the module. The core serves it as `/api/records/{kinds,search,resolve}`.
//!
//! A link is two columns in the linking table, `link_kind text` and `link_id uuid`, without a foreign key (the module may be missing from a build). Before
//! storing one, check it with [`check_link`]. The name is never stored: the UI resolves it (the record may be renamed).
use serde::Serialize;
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{ApiError, ApiResult, Registry, Scope};

/// A kind of record. The SQL gets the workspace as `$1`; `titles_sql` gets the ids as `$2 uuid[]`, `search_sql` the `ILIKE` pattern as `$2` and the limit
/// as `$3`. Both return the columns `id uuid, title text, subtitle text` (subtitle may be `''`).
#[derive(Debug, Clone, Copy, Serialize)]
pub struct RecordKind {
    /// `<module id>.<thing>`: `contacts.company`
    pub kind: &'static str,
    pub label: &'static str,
    pub plural: &'static str,
    /// the page of a record in the cabinet, `{id}` replaced: `/app/contacts/companies/{id}`
    pub route: &'static str,
    /// what a person needs to see these records (and to find them in the record picker)
    pub permission: &'static str,
    #[serde(skip)]
    pub titles_sql: &'static str,
    #[serde(skip)]
    pub search_sql: &'static str,
}

/// A record as the registry shows it.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RecordRef {
    #[sqlx(default)]
    pub kind: String,
    pub id: Uuid,
    pub title: String,
    pub subtitle: String,
}

/// The kinds of records the person may see in this workspace.
#[must_use]
pub fn visible_kinds<'a>(registry: &'a Registry, s: &Scope) -> Vec<&'a RecordKind> {
    registry.record_kinds().iter().filter(|k| s.can(k.permission)).collect()
}

/// The names of these records of one kind (the ones the workspace has; a missing id is simply not in the answer).
pub async fn titles(db: &mut PgConnection, kind: &RecordKind, workspace_id: Uuid, ids: &[Uuid]) -> ApiResult<Vec<RecordRef>> {
    let mut rows: Vec<RecordRef> = sqlx::query_as(kind.titles_sql).bind(workspace_id).bind(ids).fetch_all(&mut *db).await?;
    for r in &mut rows {
        kind.kind.clone_into(&mut r.kind);
    }
    Ok(rows)
}

/// The records of one kind whose name matches `q` (any part, any case).
pub async fn search(db: &mut PgConnection, kind: &RecordKind, workspace_id: Uuid, q: &str, limit: i64) -> ApiResult<Vec<RecordRef>> {
    let pattern = format!("%{}%", q.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let mut rows: Vec<RecordRef> = sqlx::query_as(kind.search_sql).bind(workspace_id).bind(pattern).bind(limit).fetch_all(&mut *db).await?;
    for r in &mut rows {
        kind.kind.clone_into(&mut r.kind);
    }
    Ok(rows)
}

/// That a link to be stored points at a record of a known kind in the workspace. `""` with no id is "no link"; a kind without an id or an id without a
/// kind is a 400, an unknown kind or a missing record too.
pub async fn check_link(db: &mut PgConnection, registry: &Registry, workspace_id: Uuid, kind: &str, id: Option<Uuid>) -> ApiResult<()> {
    match (kind.is_empty(), id) {
        (true, None) => Ok(()),
        (false, Some(id)) => {
            let k = registry.record_kind(kind).ok_or_else(|| ApiError::bad_request("Unknown kind of record"))?;
            if titles(db, k, workspace_id, &[id]).await?.is_empty() { Err(ApiError::bad_request("The linked record was not found")) } else { Ok(()) }
        }
        _ => Err(ApiError::bad_request("A link needs both a kind and an id")),
    }
}
