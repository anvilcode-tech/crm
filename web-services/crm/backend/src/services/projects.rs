//! Projects (the products a team makes, for a customer or its own) and the roadmap of each: its features in groups, with their state on the web and in the phone app,
//! their tests and how far they are released.
use std::collections::HashMap;

use sea_orm::{ActiveModelTrait, ColumnTrait, ConnectionTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set, TransactionTrait};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, iso, opt, text};
use crate::{
    api::{ApiError, ApiResult},
    models::_entities::{customers, project_features, projects},
};

const WHAT: &str = "Project";
const FEATURE: &str = "Feature";

pub const STATES: [&str; 4] = ["done", "partial", "missing", "na"];
pub const RELEASES: [&str; 4] = ["none", "local", "staging", "production"];
pub const TESTS: [&str; 5] = ["both", "e2e", "api", "demo", "none"];

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub website: Option<String>,
    pub description: Option<String>,
    pub customer_id: Option<String>,
    pub next_steps: Option<Vec<String>>,
}

#[derive(Debug, Default, Deserialize)]
pub struct FeatureInput {
    pub group: String,
    pub name: String,
    pub description: Option<String>,
    pub web: Option<String>,
    pub phone: Option<String>,
    pub web_release: Option<String>,
    pub phone_release: Option<String>,
    pub tests: Option<String>,
    pub rerun: Option<bool>,
    pub missing: Option<Vec<String>>,
    pub tasks: Option<Vec<String>>,
    pub test_files: Option<Vec<String>>,
}

/// `PUT /projects/{id}/roadmap`: the whole roadmap at once (an import from a file).
#[derive(Debug, Deserialize)]
pub struct RoadmapInput {
    pub next_steps: Option<Vec<String>>,
    pub features: Vec<FeatureInput>,
}

fn view(p: &projects::Model, customer: Option<&str>, features: usize, released: usize) -> Value {
    json!({
        "id": p.id.to_string(), "name": p.name, "website": p.website, "description": p.description, "customer_id": p.customer_id.map(|c| c.to_string()), "customer_name": customer,
        "next_steps": p.next_steps, "updated_at": iso(p.updated_at), "features": features, "released": released,
    })
}

fn feature_view(f: &project_features::Model) -> Value {
    json!({
        "id": f.id.to_string(), "project_id": f.project_id.to_string(), "group": f.group_name, "name": f.name, "description": f.description, "web": f.web, "phone": f.phone,
        "web_release": f.web_release, "phone_release": f.phone_release, "tests": f.tests, "rerun": f.rerun, "missing": f.missing, "tasks": f.tasks, "test_files": f.test_files,
    })
}

/// The lines of a list, trimmed, without the empty ones.
fn lines(v: Option<Vec<String>>) -> Value {
    json!(v.unwrap_or_default().iter().map(|s| s.trim()).filter(|s| !s.is_empty()).collect::<Vec<_>>())
}

fn one_of(v: Option<String>, label: &str, list: &[&str], default: &str) -> ApiResult<String> {
    let v = opt(v).unwrap_or_else(|| default.to_string());
    if list.contains(&v.as_str()) { Ok(v) } else { Err(ApiError::bad_request(format!("{label} must be one of: {}", list.join(", ")))) }
}

fn is_released(f: &project_features::Model) -> bool {
    f.web_release == "production"
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<projects::Model> {
    projects::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

async fn customer_name(db: &DatabaseConnection, id: Option<i64>) -> ApiResult<Option<String>> {
    Ok(match id {
        Some(id) => customers::Entity::find_by_id(id).one(db).await?.map(|c| c.name),
        None => None,
    })
}

async fn detail(db: &DatabaseConnection, p: &projects::Model) -> ApiResult<Value> {
    let rows = project_features::Entity::find().filter(project_features::Column::ProjectId.eq(p.id)).order_by_asc(project_features::Column::Position).order_by_asc(project_features::Column::Id).all(db).await?;
    let mut out = view(p, customer_name(db, p.customer_id).await?.as_deref(), rows.len(), rows.iter().filter(|f| is_released(f)).count());
    out["roadmap"] = rows.iter().map(feature_view).collect();
    Ok(out)
}

/// The checked fields of a project: (name, website, description, customer).
async fn check(db: &DatabaseConnection, pid: i64, input: &Input) -> ApiResult<(String, String, String, Option<i64>)> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Project name is required"));
    }
    let customer = match opt(input.customer_id.clone()) {
        Some(id) => Some(customers::Entity::find_by_id(id_of(&id, "Customer")?).one(db).await?.filter(|c| c.workspace_id == pid).ok_or_else(|| ApiError::missing("Customer"))?.id),
        None => None,
    };
    Ok((name, text(input.website.clone()), text(input.description.clone()), customer))
}

/// A feature row of the input, not saved yet.
fn feature_row(pid: i64, project: i64, position: i32, input: FeatureInput) -> ApiResult<project_features::ActiveModel> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Feature name is required"));
    }
    let group = input.group.trim().to_string();
    if group.is_empty() {
        return Err(ApiError::bad_request("Group is required"));
    }
    Ok(project_features::ActiveModel {
        workspace_id: Set(pid),
        project_id: Set(project),
        position: Set(position),
        group_name: Set(group),
        name: Set(name),
        description: Set(text(input.description)),
        web: Set(one_of(input.web, "Web", &STATES, "missing")?),
        phone: Set(one_of(input.phone, "Phone app", &STATES, "na")?),
        web_release: Set(one_of(input.web_release, "Release", &RELEASES, "none")?),
        phone_release: Set(one_of(input.phone_release, "Release", &RELEASES, "none")?),
        tests: Set(one_of(input.tests, "Tests", &TESTS, "none")?),
        rerun: Set(input.rerun.unwrap_or(false)),
        missing: Set(lines(input.missing)),
        tasks: Set(lines(input.tasks)),
        test_files: Set(lines(input.test_files)),
        ..Default::default()
    })
}

/// A change of the roadmap is a change of the project: its date moves.
async fn touch<C: ConnectionTrait>(db: &C, p: projects::Model) -> ApiResult<projects::Model> {
    let mut am = p.into_active_model();
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    let rows = projects::Entity::find().filter(projects::Column::WorkspaceId.eq(pid)).order_by_asc(projects::Column::Id).all(db).await?;
    let names: HashMap<i64, String> = customers::Entity::find().filter(customers::Column::Id.is_in(rows.iter().filter_map(|p| p.customer_id))).all(db).await?.into_iter().map(|c| (c.id, c.name)).collect();
    let mut counts: HashMap<i64, (usize, usize)> = HashMap::new();
    for f in project_features::Entity::find().filter(project_features::Column::WorkspaceId.eq(pid)).all(db).await? {
        let c = counts.entry(f.project_id).or_default();
        c.0 += 1;
        c.1 += usize::from(is_released(&f));
    }
    Ok(rows
        .iter()
        .map(|p| {
            let (features, released) = counts.get(&p.id).copied().unwrap_or_default();
            view(p, p.customer_id.and_then(|c| names.get(&c)).map(String::as_str), features, released)
        })
        .collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    detail(db, &find(db, pid, id).await?).await
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Value> {
    let (name, website, description, customer_id) = check(db, pid, &input).await?;
    let row = projects::ActiveModel {
        workspace_id: Set(pid),
        customer_id: Set(customer_id),
        name: Set(name),
        website: Set(website),
        description: Set(description),
        next_steps: Set(lines(input.next_steps)),
        ..Default::default()
    }
    .insert(db)
    .await?;
    detail(db, &row).await
}

pub async fn update(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Value> {
    let row = find(db, pid, id).await?;
    let (name, website, description, customer_id) = check(db, pid, &input).await?;
    let mut am = row.into_active_model();
    am.name = Set(name);
    am.website = Set(website);
    am.description = Set(description);
    am.customer_id = Set(customer_id);
    am.next_steps = Set(lines(input.next_steps));
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    let row = am.update(db).await?;
    detail(db, &row).await
}

/// Deletes the project; its roadmap goes with it (the foreign key cascades).
pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    projects::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

/// Puts a whole roadmap in place of the old one: all of it or, on an error, nothing.
pub async fn replace_roadmap(db: &DatabaseConnection, pid: i64, id: &str, input: RoadmapInput) -> ApiResult<Value> {
    let row = find(db, pid, id).await?;
    let mut rows = Vec::with_capacity(input.features.len());
    for (i, f) in input.features.into_iter().enumerate() {
        rows.push(feature_row(pid, row.id, i32::try_from(i).unwrap_or(i32::MAX), f)?);
    }
    let tx = db.begin().await?;
    project_features::Entity::delete_many().filter(project_features::Column::ProjectId.eq(row.id)).exec(&tx).await?;
    for f in rows {
        f.insert(&tx).await?;
    }
    let mut am = touch(&tx, row).await?.into_active_model();
    if let Some(steps) = input.next_steps {
        am.next_steps = Set(lines(Some(steps)));
    }
    let row = am.update(&tx).await?;
    tx.commit().await?;
    detail(db, &row).await
}

async fn find_feature(db: &DatabaseConnection, project: i64, id: &str) -> ApiResult<project_features::Model> {
    project_features::Entity::find_by_id(id_of(id, FEATURE)?).one(db).await?.filter(|f| f.project_id == project).ok_or_else(|| ApiError::missing(FEATURE))
}

pub async fn create_feature(db: &DatabaseConnection, pid: i64, id: &str, input: FeatureInput) -> ApiResult<Value> {
    let project = find(db, pid, id).await?;
    let last = project_features::Entity::find().filter(project_features::Column::ProjectId.eq(project.id)).order_by_desc(project_features::Column::Position).one(db).await?;
    let row = feature_row(pid, project.id, last.map_or(0, |f| f.position.saturating_add(1)), input)?.insert(db).await?;
    touch(db, project).await?;
    Ok(feature_view(&row))
}

pub async fn update_feature(db: &DatabaseConnection, pid: i64, id: &str, feature_id: &str, input: FeatureInput) -> ApiResult<Value> {
    let project = find(db, pid, id).await?;
    let old = find_feature(db, project.id, feature_id).await?;
    let mut am = feature_row(pid, project.id, old.position, input)?;
    am.id = Set(old.id);
    let row = am.update(db).await?;
    touch(db, project).await?;
    Ok(feature_view(&row))
}

pub async fn delete_feature(db: &DatabaseConnection, pid: i64, id: &str, feature_id: &str) -> ApiResult<()> {
    let project = find(db, pid, id).await?;
    let row = find_feature(db, project.id, feature_id).await?;
    project_features::Entity::delete_by_id(row.id).exec(db).await?;
    touch(db, project).await?;
    Ok(())
}
