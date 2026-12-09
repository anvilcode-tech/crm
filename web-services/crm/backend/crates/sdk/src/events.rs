//! Events between modules: a durable outbox (`anvil_events`, created by the core). A module writes an event in the same transaction as its data, the server
//! hands every new event to the modules that subscribe to its kind ([`crate::Module::subscribes`]). Several server instances share the work (`FOR UPDATE SKIP LOCKED`).
//! An event is handed out once: a handler that fails logs and loses it, it does not run again.
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

use crate::ApiResult;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Event {
    pub id: i64,
    pub workspace_id: Option<Uuid>,
    pub actor_id: Option<Uuid>,
    /// `<module id>.<what happened>`, for example `contacts.created`
    pub kind: String,
    pub payload: Value,
    pub created_at: DateTime<Utc>,
}

/// Writes an event. Pass the transaction of the change (`&mut *tx`) so the event exists only if the change does.
pub async fn emit<'e, E: sqlx::PgExecutor<'e>>(executor: E, workspace_id: Uuid, actor_id: Option<Uuid>, kind: &str, payload: Value) -> ApiResult<()> {
    sqlx::query("INSERT INTO anvil_events (workspace_id, actor_id, kind, payload) VALUES ($1, $2, $3, $4)")
        .bind(workspace_id)
        .bind(actor_id)
        .bind(kind)
        .bind(payload)
        .execute(executor)
        .await?;
    Ok(())
}

/// Whether a subscription pattern takes a kind: the kind itself, `*` (everything) or a prefix `contacts.*`.
#[must_use]
pub fn matches(pattern: &str, kind: &str) -> bool {
    pattern == "*" || pattern == kind || pattern.strip_suffix('*').is_some_and(|p| p.ends_with('.') && kind.starts_with(p))
}

#[cfg(test)]
mod tests {
    use super::matches;

    #[test]
    fn patterns() {
        assert!(matches("*", "contacts.created"));
        assert!(matches("contacts.*", "contacts.created"));
        assert!(matches("contacts.created", "contacts.created"));
        assert!(!matches("contacts.*", "contactsx.created"));
        assert!(!matches("deals.*", "contacts.created"));
    }
}
