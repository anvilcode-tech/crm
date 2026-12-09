//! Contacts: the people and the companies of a workspace (clients, prospects, suppliers, partners). A part of the core (the star rule of
//! docs/modules.md): every build has it, and every module may point at `contacts` and `contacts_companies` with a foreign key. It keeps the id
//! `contacts` of the module it was before, so its routes, permissions, events, record kinds and migration history did not change.
//!
//! Routes (at `/api/contacts`): people `GET /?q=&company_id=`, `POST /`, `GET|PUT|DELETE /{id}`; companies in [`companies`] (`/companies...`).
//! Events: `contacts.created`, `contacts.updated`, `contacts.deleted`, `contacts.company.created`, `contacts.company.updated`, `contacts.company.deleted`.
//! A person names a company by `company_id`, or by `company` (a name: the company is found, or made as a client).
pub mod companies;

use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub struct Contacts;

/// The companies of a demo workspace (name, kind, website) and their people (name, job title, e-mail, phone, index of the company).
const DEMO_COMPANIES: [(&str, &str, &str); 5] = [
    ("Corner Cafe", "client", "cornercafe.example"),
    ("Green Office", "client", "greenoffice.example"),
    ("Sunrise School", "prospect", "sunrise.example"),
    ("Valley Mill", "supplier", "valleymill.example"),
    ("Fresh Dairy", "supplier", "freshdairy.example"),
];
const DEMO_CONTACTS: [(&str, &str, &str, &str, usize); 8] = [
    ("Ada Lovelace", "Owner", "ada@cornercafe.example", "+44 20 7946 0001", 0),
    ("Grace Hopper", "Office manager", "grace@greenoffice.example", "+1 202 555 0102", 1),
    ("Alan Turing", "Head of the canteen", "alan@sunrise.example", "+44 20 7946 0003", 2),
    ("Katherine Johnson", "Sales", "katherine@valleymill.example", "+1 757 555 0104", 3),
    ("Linus Torvalds", "Driver", "linus@valleymill.example", "+358 9 555 0105", 3),
    ("Margaret Hamilton", "Sales manager", "margaret@freshdairy.example", "+1 617 555 0106", 4),
    ("Tim Berners-Lee", "Chef", "tim@cornercafe.example", "+44 20 7946 0007", 0),
    ("Hedy Lamarr", "Accountant", "hedy@greenoffice.example", "+1 310 555 0108", 1),
];

#[async_trait]
impl Module for Contacts {
    fn id(&self) -> &'static str {
        "contacts"
    }
    fn label(&self) -> &'static str {
        "Contacts"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        // its own version line under the id `contacts` (`migrations/contacts/`), as when it was a module: nothing to migrate for the move
        vec![
            Migration { version: 1, name: "0001_contacts.sql", sql: include_str!("../../migrations/contacts/0001_contacts.sql") },
            Migration { version: 2, name: "0002_companies.sql", sql: include_str!("../../migrations/contacts/0002_companies.sql") },
        ]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "contacts.read", label: "See people and companies", default_roles: &Role::ALL },
            Permission { code: "contacts.write", label: "Add and edit people and companies", default_roles: &Role::ALL },
            Permission { code: "contacts.delete", label: "Delete people and companies", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    /// The admin of the installation sees how many contacts every workspace keeps (the page "Contacts by workspace" of frontend/app/src/contacts).
    fn admin_permissions(&self) -> &'static [&'static str] {
        &["contacts.workspaces.list"]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        seed_demo(&mut *tx, demo.workspace_id, demo.owner_id).await
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(
            Router::new()
                .route("/", get(list).post(create))
                .route("/{id}", get(one).put(update).delete(remove))
                .merge(companies::router())
                .route("/admin/workspaces", get(admin_workspaces)),
        )
    }
    fn record_kinds(&self) -> Vec<RecordKind> {
        vec![
            RecordKind {
                kind: "contacts.person",
                label: "Person",
                plural: "People",
                route: "/app/contacts/{id}",
                permission: "contacts.read",
                titles_sql: "SELECT c.id, c.name AS title, COALESCE(co.name, c.job_title) AS subtitle FROM contacts c LEFT JOIN contacts_companies co ON co.id = c.company_id
                              WHERE c.workspace_id = $1 AND c.id = ANY($2)",
                search_sql: "SELECT c.id, c.name AS title, COALESCE(co.name, c.job_title) AS subtitle FROM contacts c LEFT JOIN contacts_companies co ON co.id = c.company_id
                              WHERE c.workspace_id = $1 AND (c.name ILIKE $2 OR c.email ILIKE $2) ORDER BY lower(c.name) LIMIT $3",
            },
            RecordKind {
                kind: "contacts.company",
                label: "Company",
                plural: "Companies",
                route: "/app/contacts/companies/{id}",
                permission: "contacts.read",
                titles_sql: "SELECT id, name AS title, website AS subtitle FROM contacts_companies WHERE workspace_id = $1 AND id = ANY($2)",
                search_sql: "SELECT id, name AS title, website AS subtitle FROM contacts_companies WHERE workspace_id = $1 AND name ILIKE $2 ORDER BY lower(name) LIMIT $3",
            },
        ]
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![
            Arc::new(TableCount { key: "contacts", label: "People", table: "contacts" }),
            Arc::new(TableCount { key: "contacts_companies", label: "Companies", table: "contacts_companies" }),
        ]
    }
}

/// The demo companies and their people in a workspace (the demo workspace, the lab's example shop); nothing when the workspace already has companies.
pub async fn seed_demo(tx: &mut sqlx::PgConnection, workspace_id: Uuid, owner_id: Uuid) -> ApiResult<()> {
    let any: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM contacts_companies WHERE workspace_id = $1)").bind(workspace_id).fetch_one(&mut *tx).await?;
    if any {
        return Ok(());
    }
    let mut ids = Vec::with_capacity(DEMO_COMPANIES.len());
    for (name, kind, website) in DEMO_COMPANIES {
        ids.push(companies::insert(&mut *tx, workspace_id, &companies::SeedCompany { name, kind, website, email: "", phone: "", created_by: Some(owner_id) }).await?);
    }
    for (name, job_title, email, phone, company) in DEMO_CONTACTS {
        sqlx::query("INSERT INTO contacts (workspace_id, name, job_title, email, phone, company_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)")
            .bind(workspace_id)
            .bind(name)
            .bind(job_title)
            .bind(email)
            .bind(phone)
            .bind(ids[company])
            .bind(owner_id)
            .execute(&mut *tx)
            .await?;
    }
    Ok(())
}

/// A person with the name of their company (`company`, read only: the company is changed by `company_id` or by its name).
const SELECT: &str = "SELECT c.id, c.name, c.job_title, c.email, c.phone, c.company_id, COALESCE(co.name, '') AS company, c.custom_fields, c.created_at, c.updated_at
  FROM contacts c LEFT JOIN contacts_companies co ON co.id = c.company_id";

#[derive(Serialize, sqlx::FromRow)]
struct Contact {
    id: Uuid,
    name: String,
    job_title: String,
    email: String,
    phone: String,
    company_id: Option<Uuid>,
    company: String,
    custom_fields: Value,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
struct Input {
    name: String,
    #[serde(default)]
    job_title: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    phone: String,
    /// the company by id; wins over `company`
    #[serde(default)]
    company_id: Option<Uuid>,
    /// the company by name: found (any case), or made as a client; empty: no company
    #[serde(default)]
    company: String,
    custom_fields: Option<Value>,
}

impl Input {
    fn checked(mut self) -> ApiResult<Self> {
        self.name = self.name.trim().to_string();
        self.job_title = self.job_title.trim().to_string();
        self.email = self.email.trim().to_lowercase();
        self.phone = self.phone.trim().to_string();
        self.company = self.company.trim().to_string();
        if self.name.is_empty() {
            return Err(ApiError::bad_request("Name is required"));
        }
        if self.job_title.chars().count() > 120 {
            return Err(ApiError::bad_request("A job title is at most 120 characters"));
        }
        if !self.email.is_empty() && (!self.email.contains('@') || self.email.starts_with('@') || self.email.ends_with('@')) {
            return Err(ApiError::bad_request("A valid email address is required"));
        }
        if self.custom_fields.as_ref().is_some_and(|v| !v.is_object()) {
            return Err(ApiError::bad_request("Custom fields must be an object"));
        }
        Ok(self)
    }

    /// The company of the person: the given id (of this workspace), else the company of the given name (made when missing), else none.
    async fn company_id(&self, tx: &mut sqlx::PgConnection, s: &Scope) -> ApiResult<Option<Uuid>> {
        if let Some(id) = self.company_id {
            companies::ensure(&mut *tx, s.workspace_id, id).await?;
            return Ok(Some(id));
        }
        if self.company.is_empty() {
            return Ok(None);
        }
        Ok(Some(companies::find_or_create(&mut *tx, s, &self.company).await?))
    }
}

#[derive(Deserialize)]
struct ListQuery {
    q: Option<String>,
    company_id: Option<Uuid>,
}

/// The people of the workspace, the newest first; `q` searches name, job title, e-mail, phone and company; `company_id` gives the people of one company.
async fn list(State(state): State<AppState>, s: Scope, Query(q): Query<ListQuery>) -> ApiResult<Json<Vec<Contact>>> {
    s.require("contacts.read")?;
    let text = q.q.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).map(|v| format!("%{}%", v.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        "{SELECT} WHERE c.workspace_id = $1
           AND ($2::text IS NULL OR c.name ILIKE $2 OR c.job_title ILIKE $2 OR c.email ILIKE $2 OR c.phone ILIKE $2 OR co.name ILIKE $2)
           AND ($3::uuid IS NULL OR c.company_id = $3)
         ORDER BY c.created_at DESC LIMIT 500"
    );
    Ok(Json(sqlx::query_as(&sql).bind(s.workspace_id).bind(text).bind(q.company_id).fetch_all(&state.db).await?))
}

async fn fetch(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Contact> {
    let sql = format!("{SELECT} WHERE c.workspace_id = $1 AND c.id = $2");
    sqlx::query_as(&sql).bind(workspace_id).bind(id).fetch_optional(db).await?.ok_or_else(|| ApiError::not_found("Contact"))
}

async fn one(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Contact>> {
    s.require("contacts.read")?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<Input>) -> ApiResult<Response> {
    s.require("contacts.write")?;
    let b = b.checked()?;
    let mut tx = state.db.begin().await?;
    let company_id = b.company_id(&mut tx, &s).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO contacts (workspace_id, name, job_title, email, phone, company_id, custom_fields, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(&b.name)
    .bind(&b.job_title)
    .bind(&b.email)
    .bind(&b.phone)
    .bind(company_id)
    .bind(b.custom_fields.unwrap_or_else(|| json!({})))
    .bind(s.viewer.id)
    .fetch_one(&mut *tx)
    .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.created", json!({ "id": id, "name": b.name, "company_id": company_id })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(fetch(&state.db, s.workspace_id, id).await?)).into_response())
}

async fn update(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<Input>) -> ApiResult<Json<Contact>> {
    s.require("contacts.write")?;
    let b = b.checked()?;
    let mut tx = state.db.begin().await?;
    let company_id = b.company_id(&mut tx, &s).await?;
    let done = sqlx::query(
        "UPDATE contacts SET name = $3, job_title = $4, email = $5, phone = $6, company_id = $7, custom_fields = COALESCE($8, custom_fields), updated_at = now()
         WHERE workspace_id = $1 AND id = $2",
    )
    .bind(s.workspace_id)
    .bind(id)
    .bind(&b.name)
    .bind(&b.job_title)
    .bind(&b.email)
    .bind(&b.phone)
    .bind(company_id)
    .bind(b.custom_fields)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Contact"));
    }
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.updated", json!({ "id": id, "name": b.name, "company_id": company_id })).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("contacts.delete")?;
    let mut tx = state.db.begin().await?;
    let name: Option<String> =
        sqlx::query_scalar("DELETE FROM contacts WHERE workspace_id = $1 AND id = $2 RETURNING name").bind(s.workspace_id).bind(id).fetch_optional(&mut *tx).await?;
    let name = name.ok_or_else(|| ApiError::not_found("Contact"))?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "contacts.deleted", json!({ "id": id, "name": name })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, sqlx::FromRow)]
struct WorkspaceCount {
    workspace_id: Uuid,
    workspace: String,
    contacts: i64,
    last_added: Option<DateTime<Utc>>,
}

/// The admin route of the module (`/api/contacts/admin/workspaces`): every workspace of the installation with its number of contacts, `{ total, items }` like
/// the lists of the shared admin. Not scoped to a workspace: it needs the admin permission, not a workspace role.
async fn admin_workspaces(State(state): State<AppState>, admin: Admin) -> ApiResult<Json<Value>> {
    admin.require("contacts.workspaces.list")?;
    let items: Vec<WorkspaceCount> = sqlx::query_as(
        "SELECT w.id AS workspace_id, w.name AS workspace, count(c.id) AS contacts, max(c.created_at) AS last_added
         FROM workspaces w LEFT JOIN contacts c ON c.workspace_id = w.id GROUP BY w.id, w.name ORDER BY count(c.id) DESC, w.name",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(json!({ "total": items.len(), "items": items })))
}
