//! The admin page "Modules" (`GET /api/admin/modules`, admin permission `system.modules.list`): what this installation runs. For every module of the build:
//! its version, whether it is a part of the core, the modules it works with (by the events it handles), what it brings (permissions, record kinds, events it handles) and its migrations compared with `anvil_migrations`; then the
//! modules that left the build but still have tables (their applied migrations stay, so switching them back on continues from there); and the event outbox.
use anvilcrm_sdk::prelude::*;
use axum::http::HeaderMap;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::admin::gate;

#[derive(Serialize)]
struct MigrationRow {
    version: i64,
    name: String,
    /// `applied`; `pending` (in the code, not run yet: another instance is starting, or the start failed); `changed` (its SQL differs from what ran);
    /// `removed` (ran, but no longer in the code)
    status: &'static str,
    applied_at: Option<DateTime<Utc>>,
}

#[derive(Serialize)]
struct ModuleRow {
    id: String,
    label: String,
    version: String,
    /// a part of the core (`core`, `contacts`): always in the build and on
    core: bool,
    /// the modules whose events it handles (`*`: every module); information only, a module needs nothing but the core (the star rule)
    works_with: Vec<String>,
    /// false: not in this build any more, its tables and applied migrations are kept
    in_build: bool,
    permissions: Vec<String>,
    admin_permissions: Vec<String>,
    record_kinds: Vec<String>,
    subscribes: Vec<String>,
    migrations: Vec<MigrationRow>,
}

#[derive(sqlx::FromRow)]
struct Applied {
    module: String,
    version: i64,
    name: String,
    checksum: String,
    applied_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow)]
struct Outbox {
    pending: i64,
    oldest_pending: Option<DateTime<Utc>>,
    processed_day: i64,
    last_processed: Option<DateTime<Utc>>,
}

pub(crate) async fn modules(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    gate(&state, &headers, "system.modules.list").await?;
    let applied: Vec<Applied> =
        sqlx::query_as("SELECT module, version, name, checksum, applied_at FROM anvil_migrations ORDER BY module, version").fetch_all(&state.db).await?;
    let mut items = Vec::new();
    for m in state.registry.modules() {
        let mut code = m.migrations();
        code.sort_by_key(|x| x.version);
        let mine: Vec<&Applied> = applied.iter().filter(|a| a.module == m.id()).collect();
        let mut migrations: Vec<MigrationRow> = code
            .iter()
            .map(|mig| {
                let ran = mine.iter().find(|a| a.version == mig.version);
                let status = match ran {
                    None => "pending",
                    Some(a) if a.checksum != hex::encode(Sha256::digest(mig.sql.as_bytes())) => "changed",
                    Some(_) => "applied",
                };
                MigrationRow { version: mig.version, name: mig.name.to_owned(), status, applied_at: ran.map(|a| a.applied_at) }
            })
            .collect();
        migrations.extend(mine.iter().filter(|a| !code.iter().any(|c| c.version == a.version)).map(|a| MigrationRow {
            version: a.version,
            name: a.name.clone(),
            status: "removed",
            applied_at: Some(a.applied_at),
        }));
        items.push(ModuleRow {
            id: m.id().to_owned(),
            label: m.label().to_owned(),
            version: m.version().to_owned(),
            core: crate::PARTS.contains(&m.id()),
            works_with: works_with(&state, m.id(), m.subscribes()),
            in_build: true,
            permissions: m.permissions().into_iter().map(|p| p.code.to_owned()).collect(),
            admin_permissions: m.admin_permissions().iter().map(|p| (*p).to_owned()).collect(),
            record_kinds: m.record_kinds().into_iter().map(|k| k.kind.to_owned()).collect(),
            subscribes: m.subscribes().iter().map(|s| (*s).to_owned()).collect(),
            migrations,
        });
    }
    // modules with applied migrations that this build does not have
    let mut gone: Vec<&str> = applied.iter().map(|a| a.module.as_str()).filter(|id| !state.registry.has(id)).collect();
    gone.dedup();
    for id in gone {
        items.push(ModuleRow {
            id: id.to_owned(),
            label: id.to_owned(),
            version: String::new(),
            core: false,
            works_with: Vec::new(),
            in_build: false,
            permissions: Vec::new(),
            admin_permissions: Vec::new(),
            record_kinds: Vec::new(),
            subscribes: Vec::new(),
            migrations: applied
                .iter()
                .filter(|a| a.module == id)
                .map(|a| MigrationRow { version: a.version, name: a.name.clone(), status: "applied", applied_at: Some(a.applied_at) })
                .collect(),
        });
    }
    let outbox: Outbox = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE processed_at IS NULL) AS pending, min(created_at) FILTER (WHERE processed_at IS NULL) AS oldest_pending,
                count(*) FILTER (WHERE processed_at > now() - interval '1 day') AS processed_day, max(processed_at) AS last_processed
           FROM anvil_events",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(Json(json!({ "items": items, "total": items.len(), "outbox": outbox })))
}

/// The other modules of the build whose events `subscribes` matches (`deals.won`, `deals.*`: deals; `*`: every module, as `*`).
fn works_with(state: &AppState, me: &str, subscribes: &[&str]) -> Vec<String> {
    if subscribes.contains(&"*") {
        return vec!["*".to_owned()];
    }
    let mut ids: Vec<String> = subscribes
        .iter()
        .filter_map(|p| p.split('.').next())
        .filter(|id| *id != me && state.registry.has(id))
        .map(str::to_owned)
        .collect();
    ids.dedup();
    ids
}
