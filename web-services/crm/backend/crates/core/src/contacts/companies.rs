//! Companies (at `/api/contacts/companies`): the clients, prospects, suppliers and partners of a workspace, each with its people. `GET /?q=&kind=`, `POST /`,
//! `GET|PUT|DELETE /{id}`. Deleting a company keeps its people, without a company. Other modules point at `contacts_companies(id)` with a foreign key
//! (it is a core table), or link to it as `contacts.company` (`link_kind`, `link_id`).
use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub const KINDS: [&str; 5] = ["client", "prospect", "supplier", "partner", "other"];

pub fn router() -> Router<AppState> {
    Router::new().route("/companies", get(list).post(create)).route("/companies/{id}", get(one).put(update).delete(remove))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Company {
    id: Uuid,
    name: String,
    kind: String,
    website: String,
    email: String,
    phone: String,
    address: String,
    note: String,
    custom_fields: Value,
    people: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

const SELECT: &str = "SELECT co.id, co.name, co.kind, co.website, co.email, co.phone, co.address, co.note, co.custom_fields,
       (SELECT count(*) FROM contacts c WHERE c.company_id = co.id) AS people, co.created_at, co.updated_at
  FROM contacts_companies co";

/// A company for a seed (the demo workspace, the lab's example workspaces, a solution).
pub struct SeedCompany<'a> {
    pub name: &'a str,
    /// one of [`KINDS`]
    pub kind: &'a str,
    pub website: &'a str,
    pub email: &'a str,
    pub phone: &'a str,
    pub created_by: Option<Uuid>,
}

/// Inserts a company directly (no events); a name the workspace already has returns that company.
pub async fn insert(tx: &mut sqlx::PgConnection, workspace_id: Uuid, c: &SeedCompany<'_>) -> ApiResult<Uuid> {
    if let Some(id) = by_name(&mut *tx, workspace_id, c.name).await? {
        return Ok(id);
    }
    Ok(sqlx::query_scalar("INSERT INTO contacts_companies (workspace_id, name, kind, website, email, phone, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id")
        .bind(workspace_id)
        .bind(c.name)
        .bind(c.kind)
        .bind(c.website)
        .bind(c.email)
        .bind(c.phone)
        .bind(c.created_by)
        .fetch_one(&mut *tx)
        .await?)
}

async fn by_name(tx: &mut sqlx::PgConnection, workspace_id: Uuid, name: &str) -> ApiResult<Option<Uuid>> {
    Ok(sqlx::query_scalar("SELECT id FROM contacts_companies WHERE workspace_id = $1 AND lower(name) = lower($2)").bind(workspace_id).bind(name.trim()).fetch_optional(&mut *tx).await?)
}

/// That the company exists in the workspace.
pub(crate) async fn ensure(tx: &mut sqlx::PgConnection, workspace_id: Uuid, id: Uuid) -> ApiResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM contacts_companies WHERE id = $1 AND workspace_id = $2)").bind(id).bind(workspace_id).fetch_one(&mut *tx).await?;
    if ok { Ok(()) } else { Err(ApiError::not_found("Company")) }
}

/// The company of this name (any case), made as a client when the workspace has none: a person's form names a company by typing it.
pub(crate) async fn find_or_create(tx: &mut sqlx::PgConnection, s: &Scope, name: &str) -> ApiResult<Uuid> {
    let name = check_name(name)?;
    if let Some(id) = by_name(&mut *tx, s.workspace_id, &name).await? {
        return Ok(id);
    }
    let id: Uuid = sqlx::query_scalar("INSERT INTO contacts_companies (workspace_id, name, created_by) VALUES ($1, $2, $3) RETURNING id")
        .bind(s.workspace_id)
        .bind(&name)
        .bind(s.viewer.id)
        .fetch_one(&mut *tx)
        .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.company.created", json!({ "id": id, "name": name, "kind": "client" })).await?;
    Ok(id)
}

fn check_name(v: &str) -> ApiResult<String> {
    let v = v.trim();
    if v.is_empty() || v.chars().count() > 200 {
        return Err(ApiError::bad_request("A company name is 1 to 200 characters"));
    }
    Ok(v.to_owned())
}

#[derive(Deserialize)]
struct ListQuery {
    q: Option<String>,
    kind: Option<String>,
}

/// The companies of the workspace by name; `q` searches name, website, e-mail and phone; `kind` keeps one kind.
async fn list(State(state): State<AppState>, s: Scope, Query(q): Query<ListQuery>) -> ApiResult<Json<Vec<Company>>> {
    s.require("contacts.read")?;
    let kind = q.kind.filter(|k| !k.is_empty());
    if let Some(k) = kind.as_deref()
        && !KINDS.contains(&k)
    {
        return Err(ApiError::bad_request("Unknown kind of company"));
    }
    let text = q.q.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty()).map(|v| format!("%{}%", v.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        "{SELECT} WHERE co.workspace_id = $1 AND ($2::text IS NULL OR co.kind = $2)
           AND ($3::text IS NULL OR co.name ILIKE $3 OR co.website ILIKE $3 OR co.email ILIKE $3 OR co.phone ILIKE $3)
         ORDER BY lower(co.name) LIMIT 500"
    );
    Ok(Json(sqlx::query_as(&sql).bind(s.workspace_id).bind(kind).bind(text).fetch_all(&state.db).await?))
}

async fn fetch(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Company> {
    sqlx::query_as(&format!("{SELECT} WHERE co.workspace_id = $1 AND co.id = $2")).bind(workspace_id).bind(id).fetch_optional(db).await?.ok_or_else(|| ApiError::not_found("Company"))
}

async fn one(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Company>> {
    s.require("contacts.read")?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

#[derive(Deserialize)]
struct Input {
    name: String,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    website: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    address: String,
    #[serde(default)]
    note: String,
    custom_fields: Option<Value>,
}

struct Checked {
    name: String,
    kind: String,
    website: String,
    email: String,
    phone: String,
    address: String,
    note: String,
    custom_fields: Option<Value>,
}

fn check(b: Input) -> ApiResult<Checked> {
    let name = check_name(&b.name)?;
    let kind = b.kind.unwrap_or_else(|| "client".to_owned());
    if !KINDS.contains(&kind.as_str()) {
        return Err(ApiError::bad_request("Unknown kind of company"));
    }
    let email = b.email.trim().to_lowercase();
    if !email.is_empty() && (!email.contains('@') || email.starts_with('@') || email.ends_with('@')) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    let (website, phone, address, note) = (b.website.trim().to_owned(), b.phone.trim().to_owned(), b.address.trim().to_owned(), b.note.trim().to_owned());
    if website.chars().count() > 200 || email.chars().count() > 200 || phone.chars().count() > 60 || address.chars().count() > 300 || note.chars().count() > 2000 {
        return Err(ApiError::bad_request("A field of the company is too long"));
    }
    if b.custom_fields.as_ref().is_some_and(|v| !v.is_object()) {
        return Err(ApiError::bad_request("Custom fields must be an object"));
    }
    Ok(Checked { name, kind, website, email, phone, address, note, custom_fields: b.custom_fields })
}

async fn name_taken(db: &sqlx::PgPool, workspace_id: Uuid, name: &str, except: Option<Uuid>) -> ApiResult<()> {
    let taken: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM contacts_companies WHERE workspace_id = $1 AND lower(name) = lower($2) AND ($3::uuid IS NULL OR id <> $3))")
        .bind(workspace_id)
        .bind(name)
        .bind(except)
        .fetch_one(db)
        .await?;
    if taken { Err(ApiError::conflict("There is already a company with this name")) } else { Ok(()) }
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<Input>) -> ApiResult<Response> {
    s.require("contacts.write")?;
    let c = check(b)?;
    name_taken(&state.db, s.workspace_id, &c.name, None).await?;
    let mut tx = state.db.begin().await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO contacts_companies (workspace_id, name, kind, website, email, phone, address, note, custom_fields, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(&c.name)
    .bind(&c.kind)
    .bind(&c.website)
    .bind(&c.email)
    .bind(&c.phone)
    .bind(&c.address)
    .bind(&c.note)
    .bind(c.custom_fields.unwrap_or_else(|| json!({})))
    .bind(s.viewer.id)
    .fetch_one(&mut *tx)
    .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.company.created", json!({ "id": id, "name": c.name, "kind": c.kind })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(fetch(&state.db, s.workspace_id, id).await?)).into_response())
}

async fn update(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<Input>) -> ApiResult<Json<Company>> {
    s.require("contacts.write")?;
    let c = check(b)?;
    name_taken(&state.db, s.workspace_id, &c.name, Some(id)).await?;
    let mut tx = state.db.begin().await?;
    let done = sqlx::query(
        "UPDATE contacts_companies SET name = $3, kind = $4, website = $5, email = $6, phone = $7, address = $8, note = $9,
                custom_fields = COALESCE($10, custom_fields), updated_at = now()
          WHERE workspace_id = $1 AND id = $2",
    )
    .bind(s.workspace_id)
    .bind(id)
    .bind(&c.name)
    .bind(&c.kind)
    .bind(&c.website)
    .bind(&c.email)
    .bind(&c.phone)
    .bind(&c.address)
    .bind(&c.note)
    .bind(c.custom_fields)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Company"));
    }
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.company.updated", json!({ "id": id, "name": c.name, "kind": c.kind })).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// Deletes a company; its people stay, without a company.
async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("contacts.delete")?;
    let mut tx = state.db.begin().await?;
    let name: Option<String> =
        sqlx::query_scalar("DELETE FROM contacts_companies WHERE workspace_id = $1 AND id = $2 RETURNING name").bind(s.workspace_id).bind(id).fetch_optional(&mut *tx).await?;
    let name = name.ok_or_else(|| ApiError::not_found("Company"))?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.company.deleted", json!({ "id": id, "name": name })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
