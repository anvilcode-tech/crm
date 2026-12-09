//! The record registry over HTTP (at `/api/records`), for the record picker and the record links of every module:
//! - `GET /records/kinds`: the kinds the person may see (`kind`, `label`, `plural`, `route`);
//! - `GET /records/search?q=&kinds=contacts.company,agency.project`: up to 8 matches per kind (all visible kinds without `kinds`);
//! - `GET /records/resolve?refs=contacts.company:<id>,agency.project:<id>`: the names of these records, one query per kind; a ref of an unknown kind (a
//!   module that is not in the build) answers `{kind, id, missing: "module"}`, a ref of a kind the person may not see `missing: "forbidden"`, a deleted
//!   record `missing: "deleted"`.
use std::collections::BTreeMap;

use anvilcrm_sdk::{
    prelude::*,
    records::{search, titles, visible_kinds},
    RecordRef,
};
use serde::{Deserialize, Serialize};

pub fn router() -> Router<AppState> {
    Router::new().route("/records/kinds", get(kinds)).route("/records/search", get(find)).route("/records/resolve", get(resolve))
}

async fn kinds(State(state): State<AppState>, s: Scope) -> Json<Vec<RecordKind>> {
    Json(visible_kinds(&state.registry, &s).into_iter().copied().collect())
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    kinds: String,
}

async fn find(State(state): State<AppState>, s: Scope, Query(f): Query<SearchQuery>) -> ApiResult<Json<Vec<RecordRef>>> {
    let wanted: Vec<&str> = f.kinds.split(',').map(str::trim).filter(|k| !k.is_empty()).collect();
    let mut db = state.db.acquire().await?;
    let mut out = Vec::new();
    for k in visible_kinds(&state.registry, &s) {
        if wanted.is_empty() || wanted.contains(&k.kind) {
            out.extend(search(&mut db, k, s.workspace_id, &f.q, 8).await?);
        }
    }
    Ok(Json(out))
}

#[derive(Deserialize)]
struct ResolveQuery {
    #[serde(default)]
    refs: String,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Resolved {
    Found(RecordRef),
    Missing { kind: String, id: Uuid, missing: &'static str },
}

async fn resolve(State(state): State<AppState>, s: Scope, Query(f): Query<ResolveQuery>) -> ApiResult<Json<Vec<Resolved>>> {
    let mut by_kind: BTreeMap<&str, Vec<Uuid>> = BTreeMap::new();
    for r in f.refs.split(',').map(str::trim).filter(|r| !r.is_empty()).take(200) {
        let (kind, id) = r.rsplit_once(':').ok_or_else(|| ApiError::bad_request("A ref is <kind>:<id>"))?;
        let id: Uuid = id.parse().map_err(|_| ApiError::bad_request("A ref is <kind>:<id>"))?;
        by_kind.entry(kind).or_default().push(id);
    }
    let mut db = state.db.acquire().await?;
    let mut out = Vec::new();
    for (kind, ids) in by_kind {
        let missing = |why| ids.iter().map(|id| Resolved::Missing { kind: kind.to_owned(), id: *id, missing: why }).collect::<Vec<_>>();
        let Some(k) = state.registry.record_kind(kind) else {
            out.extend(missing("module"));
            continue;
        };
        if !s.can(k.permission) {
            out.extend(missing("forbidden"));
            continue;
        }
        let found = titles(&mut db, k, s.workspace_id, &ids).await?;
        for id in &ids {
            match found.iter().find(|r| r.id == *id) {
                Some(r) => out.push(Resolved::Found(r.clone())),
                None => out.push(Resolved::Missing { kind: kind.to_owned(), id: *id, missing: "deleted" }),
            }
        }
    }
    Ok(Json(out))
}
