//! Plain SQL for the tables that have no entity (events, runs, deliveries, integrations): a row comes back as JSON, with the column names of the query.
use sea_orm::{ConnectionTrait, Statement, Value as Arg};
use serde_json::Value;

use crate::api::ApiResult;

pub async fn rows<C: ConnectionTrait>(db: &C, query: &str, args: Vec<Arg>) -> ApiResult<Vec<Value>> {
    let st = Statement::from_sql_and_values(db.get_database_backend(), query, args);
    // a data-changing statement (UPDATE .. RETURNING) cannot sit in a subquery, only in a WITH
    let wrapped = format!("WITH q AS ({query}) SELECT to_jsonb(q) AS j FROM q");
    let st = Statement { sql: wrapped, ..st };
    Ok(db.query_all_raw(st).await?.iter().map(|r| r.try_get::<Value>("", "j")).collect::<Result<_, _>>()?)
}

pub async fn one<C: ConnectionTrait>(db: &C, query: &str, args: Vec<Arg>) -> ApiResult<Option<Value>> {
    Ok(rows(db, query, args).await?.into_iter().next())
}

/// Runs a statement; the number of rows it changed.
pub async fn run<C: ConnectionTrait>(db: &C, query: &str, args: Vec<Arg>) -> ApiResult<u64> {
    Ok(db.execute_raw(Statement::from_sql_and_values(db.get_database_backend(), query, args)).await?.rows_affected())
}

/// A text of a row (empty when it is missing or null).
#[must_use]
pub fn s<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or_default()
}

#[must_use]
pub fn n(row: &Value, key: &str) -> i64 {
    row[key].as_i64().unwrap_or_default()
}
