//! Counters a module offers to the rest of the system (the reports package collects them without knowing the modules).
use sqlx::PgPool;
use uuid::Uuid;

use crate::ApiResult;

#[async_trait::async_trait]
pub trait StatSource: Send + Sync {
    /// stable key, `contacts`
    fn key(&self) -> &str;
    /// English label, `Contacts`
    fn label(&self) -> &str;
    async fn count(&self, db: &PgPool, workspace_id: Uuid) -> ApiResult<i64>;
}

/// The rows of a table that has a `workspace_id` column: the usual counter.
pub struct TableCount {
    pub key: &'static str,
    pub label: &'static str,
    pub table: &'static str,
}

#[async_trait::async_trait]
impl StatSource for TableCount {
    fn key(&self) -> &str {
        self.key
    }
    fn label(&self) -> &str {
        self.label
    }
    async fn count(&self, db: &PgPool, workspace_id: Uuid) -> ApiResult<i64> {
        // the table name is a constant of the module, never input
        let sql = format!("SELECT count(*) FROM {} WHERE workspace_id = $1", self.table);
        Ok(sqlx::query_scalar::<_, i64>(&sql).bind(workspace_id).fetch_one(db).await?)
    }
}
