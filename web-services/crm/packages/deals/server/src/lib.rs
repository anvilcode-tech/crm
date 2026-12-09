//! Deals: the sales pipeline of a workspace, for any kind of business (a bakery's wholesale buyers, an agency's new clients). A deal has a title, a value,
//! a company and a person of the core, an owner and an expected date; it moves through the workspace's own stages and is then won or lost. Depends on
//! `anvilcrm-sdk` only and, by the star rule, on the core's tables only (`contacts_companies`, `contacts`, `users`, `workspaces`).
//!
//! | part of the contract | here |
//! | --- | --- |
//! | migrations | `deals` (`migrations/0001_deals.sql`: `deal_stages`, `deals`) |
//! | record kinds | `deals.deal` |
//! | workspace permissions | `deals.read`, `deals.write` (every role), `deals.delete`, `deals.settings` (owner, admin) |
//! | routes (`/api/deals`) | `GET /` (filters), `GET /summary`, `POST /`, `GET|PUT|DELETE /{id}`, `POST /{id}/won`, `POST /{id}/lost`, `POST /{id}/reopen`, `GET|PUT /stages` |
//! | events out | `deals.created`, `deals.stage.changed`, `deals.won`, `deals.lost`, `deals.deleted` |
//! | a counter | `deals` |
//! | demo data | the default stages and eight deals of the demo shop; [`seed_demo`] with [`AGENCY_DEALS`] for a seed of an agency |
use anvilcrm_sdk::chrono::NaiveDate;
use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub struct Deals;

/// The stages a workspace starts with (name, probability in percent); the owner changes them in Settings > Deal stages.
pub const DEFAULT_STAGES: [(&str, i16); 4] = [("New", 10), ("Qualified", 25), ("Proposal", 50), ("Negotiation", 75)];

/// A deal of a seed: title, index of the stage (`None`: won; `Some(-1)`: lost), value in major units, source, days until it is expected.
pub type SeedDeal = (&'static str, Option<i8>, i64, &'static str, i64);

/// The deals of the demo shop.
pub const SHOP_DEALS: [SeedDeal; 8] = [
    ("Weekly bread for the office kitchen", Some(0), 1_200, "Call", 20),
    ("Pastries for the school fair", Some(1), 800, "Site form", 12),
    ("Catering for the spring conference", Some(2), 4_500, "Referral", 30),
    ("Wholesale flour contract", Some(3), 9_000, "Mail", 10),
    ("Cafe pastry supply for the summer", Some(2), 6_000, "Call", 25),
    ("Birthday cakes for a kindergarten", Some(0), 600, "Site form", 40),
    ("Lunch boxes for the office", None, 2_400, "Referral", -5),
    ("Supermarket shelf space", Some(-1), 15_000, "Mail", -12),
];

/// The deals of a web agency.
pub const AGENCY_DEALS: [SeedDeal; 8] = [
    ("Online shop for a bakery", Some(0), 12_000, "Site form", 30),
    ("Booking app for a clinic", Some(1), 28_000, "Referral", 45),
    ("Redesign of the corporate site", Some(2), 9_500, "Mail", 21),
    ("Mobile app MVP", Some(3), 40_000, "Call", 14),
    ("Support contract for a year", Some(2), 6_000, "Mail", 35),
    ("Landing page for a product launch", Some(0), 3_000, "Site form", 50),
    ("Customer portal", None, 22_000, "Referral", -7),
    ("Marketplace integration", Some(-1), 18_000, "Call", -20),
];

#[async_trait]
impl Module for Deals {
    fn id(&self) -> &'static str {
        "deals"
    }
    fn label(&self) -> &'static str {
        "Deals"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_deals.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "deals.read", label: "See the deals of the workspace", default_roles: &Role::ALL },
            Permission { code: "deals.write", label: "Add deals, move them, win and lose them", default_roles: &Role::ALL },
            Permission { code: "deals.delete", label: "Delete deals", default_roles: &[Role::Owner, Role::Admin] },
            Permission { code: "deals.settings", label: "Change the stages of the pipeline", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(
            Router::new()
                .route("/", get(list).post(create))
                .route("/summary", get(summary))
                .route("/stages", get(list_stages).put(save_stages))
                .route("/{id}", get(get_one).put(update).delete(remove))
                .route("/{id}/won", post(win))
                .route("/{id}/lost", post(lose))
                .route("/{id}/reopen", post(reopen)),
        )
    }
    fn record_kinds(&self) -> Vec<RecordKind> {
        vec![RecordKind {
            kind: "deals.deal",
            label: "Deal",
            plural: "Deals",
            route: "/app/deals/{id}",
            permission: "deals.read",
            // the subtitle: the company
            titles_sql: "SELECT d.id, d.title, COALESCE(c.name, '') AS subtitle FROM deals d LEFT JOIN contacts_companies c ON c.id = d.company_id
                          WHERE d.workspace_id = $1 AND d.id = ANY($2)",
            search_sql: "SELECT d.id, d.title, COALESCE(c.name, '') AS subtitle FROM deals d LEFT JOIN contacts_companies c ON c.id = d.company_id
                          WHERE d.workspace_id = $1 AND (d.title ILIKE $2 OR c.name ILIKE $2) ORDER BY (d.status <> 'open'), d.created_at DESC LIMIT $3",
        }]
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "deals", label: "Deals", table: "deals" })]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        seed_demo(&mut *tx, demo.workspace_id, demo.owner_id, &SHOP_DEALS).await
    }
}

// --- stages ---------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct Stage {
    id: Uuid,
    name: String,
    position: i16,
    probability: i16,
    /// open deals in it
    deals: i64,
    value_minor: i64,
}

/// The stages of a workspace; a workspace without any gets [`DEFAULT_STAGES`] first.
async fn ensure_stages(db: &mut sqlx::PgConnection, workspace_id: Uuid) -> ApiResult<Vec<Uuid>> {
    let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM deal_stages WHERE workspace_id = $1 ORDER BY position").bind(workspace_id).fetch_all(&mut *db).await?;
    if !ids.is_empty() {
        return Ok(ids);
    }
    let mut ids = Vec::with_capacity(DEFAULT_STAGES.len());
    for (i, (name, probability)) in DEFAULT_STAGES.iter().enumerate() {
        let id: Uuid = sqlx::query_scalar("INSERT INTO deal_stages (workspace_id, name, position, probability) VALUES ($1, $2, $3, $4) RETURNING id")
            .bind(workspace_id)
            .bind(name)
            .bind(i16::try_from(i).unwrap_or(0) + 1)
            .bind(probability)
            .fetch_one(&mut *db)
            .await?;
        ids.push(id);
    }
    Ok(ids)
}

async fn fetch_stages(db: &sqlx::PgPool, workspace_id: Uuid) -> ApiResult<Vec<Stage>> {
    let mut conn = db.acquire().await?;
    ensure_stages(&mut conn, workspace_id).await?;
    Ok(sqlx::query_as(
        "SELECT s.id, s.name, s.position, s.probability, count(d.id) AS deals, COALESCE(sum(d.value_minor), 0)::bigint AS value_minor
         FROM deal_stages s LEFT JOIN deals d ON d.stage_id = s.id AND d.status = 'open'
         WHERE s.workspace_id = $1 GROUP BY s.id ORDER BY s.position",
    )
    .bind(workspace_id)
    .fetch_all(&mut *conn)
    .await?)
}

async fn list_stages(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Stage>>> {
    s.require("deals.read")?;
    Ok(Json(fetch_stages(&state.db, s.workspace_id).await?))
}

#[derive(Deserialize)]
struct StageInput {
    /// an existing stage; none: a new one
    id: Option<Uuid>,
    name: String,
    #[serde(default)]
    probability: i16,
}

/// Replaces the stages of the workspace with this list, in this order: the listed ones are renamed and moved, new ones are added, the others are deleted.
/// A stage with open deals cannot be deleted (move them first).
async fn save_stages(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<Vec<StageInput>>) -> ApiResult<Json<Vec<Stage>>> {
    s.require("deals.settings")?;
    if b.is_empty() || b.len() > 12 {
        return Err(ApiError::bad_request("A pipeline has 1 to 12 stages"));
    }
    let mut names = std::collections::HashSet::new();
    for st in &b {
        let name = st.name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err(ApiError::bad_request("A stage name is 1 to 60 characters"));
        }
        if !(0..=100).contains(&st.probability) {
            return Err(ApiError::bad_request("A probability is 0 to 100"));
        }
        if !names.insert(name.to_lowercase()) {
            return Err(ApiError::bad_request("Two stages have the same name"));
        }
    }
    let mut tx = state.db.begin().await?;
    let existing = ensure_stages(&mut tx, s.workspace_id).await?;
    if let Some(id) = b.iter().filter_map(|st| st.id).find(|id| !existing.contains(id)) {
        return Err(ApiError::bad_request(format!("Unknown stage {id}")));
    }
    for gone in existing.iter().filter(|id| !b.iter().any(|st| st.id == Some(**id))) {
        let (name, open): (String, i64) = sqlx::query_as(
            "SELECT s.name, (SELECT count(*) FROM deals d WHERE d.stage_id = s.id AND d.status = 'open') FROM deal_stages s WHERE s.id = $1",
        )
        .bind(gone)
        .fetch_one(&mut *tx)
        .await?;
        if open > 0 {
            return Err(ApiError::conflict(format!("The stage {name} has open deals: move them first")));
        }
        sqlx::query("DELETE FROM deal_stages WHERE id = $1").bind(gone).execute(&mut *tx).await?;
    }
    for (i, st) in b.iter().enumerate() {
        let position = i16::try_from(i).unwrap_or(0) + 1;
        if let Some(id) = st.id {
            sqlx::query("UPDATE deal_stages SET name = $2, position = $3, probability = $4 WHERE id = $1")
                .bind(id)
                .bind(st.name.trim())
                .bind(position)
                .bind(st.probability)
                .execute(&mut *tx)
                .await?;
        } else {
            sqlx::query("INSERT INTO deal_stages (workspace_id, name, position, probability) VALUES ($1, $2, $3, $4)")
                .bind(s.workspace_id)
                .bind(st.name.trim())
                .bind(position)
                .bind(st.probability)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(Json(fetch_stages(&state.db, s.workspace_id).await?))
}

// --- deals ----------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct Deal {
    id: Uuid,
    title: String,
    company_id: Option<Uuid>,
    company: Option<String>,
    person_id: Option<Uuid>,
    person: Option<String>,
    stage_id: Option<Uuid>,
    stage: Option<String>,
    probability: Option<i16>,
    status: String,
    value_minor: i64,
    source: String,
    owner_id: Option<Uuid>,
    owner: Option<String>,
    expected_on: Option<NaiveDate>,
    /// open and expected before today
    overdue: bool,
    note: String,
    lost_reason: String,
    closed_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

const SELECT: &str = "SELECT d.id, d.title, d.company_id, c.name AS company, d.person_id, p.name AS person, d.stage_id, s.name AS stage, s.probability,
       d.status, d.value_minor, d.source, d.owner_id, u.name AS owner, d.expected_on,
       COALESCE(d.status = 'open' AND d.expected_on < CURRENT_DATE, false) AS overdue,
       d.note, d.lost_reason, d.closed_at, d.created_at, d.updated_at
  FROM deals d
  LEFT JOIN contacts_companies c ON c.id = d.company_id
  LEFT JOIN contacts p ON p.id = d.person_id
  LEFT JOIN deal_stages s ON s.id = d.stage_id
  LEFT JOIN users u ON u.id = d.owner_id";

#[derive(Deserialize)]
struct Filter {
    /// `open` (default), `won`, `lost` or `all`
    status: Option<String>,
    q: Option<String>,
    company_id: Option<Uuid>,
    person_id: Option<Uuid>,
    owner_id: Option<Uuid>,
}

async fn list(State(state): State<AppState>, s: Scope, Query(f): Query<Filter>) -> ApiResult<Json<Vec<Deal>>> {
    s.require("deals.read")?;
    let status = f.status.unwrap_or_else(|| "open".into());
    if !["open", "won", "lost", "all"].contains(&status.as_str()) {
        return Err(ApiError::bad_request("Unknown status"));
    }
    let text = f.q.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).map(|v| format!("%{}%", v.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        "{SELECT} WHERE d.workspace_id = $1 AND ($2 = 'all' OR d.status = $2)
           AND ($3::text IS NULL OR d.title ILIKE $3 OR c.name ILIKE $3 OR p.name ILIKE $3)
           AND ($4::uuid IS NULL OR d.company_id = $4) AND ($5::uuid IS NULL OR d.person_id = $5) AND ($6::uuid IS NULL OR d.owner_id = $6)
         ORDER BY d.status <> 'open', COALESCE(d.closed_at, d.created_at) DESC LIMIT 500"
    );
    Ok(Json(sqlx::query_as(&sql).bind(s.workspace_id).bind(&status).bind(text).bind(f.company_id).bind(f.person_id).bind(f.owner_id).fetch_all(&state.db).await?))
}

async fn fetch(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Deal> {
    sqlx::query_as(&format!("{SELECT} WHERE d.workspace_id = $1 AND d.id = $2")).bind(workspace_id).bind(id).fetch_optional(db).await?.ok_or_else(|| ApiError::not_found("Deal"))
}

async fn get_one(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Deal>> {
    s.require("deals.read")?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

#[derive(Deserialize)]
struct Input {
    title: String,
    company_id: Option<Uuid>,
    person_id: Option<Uuid>,
    /// default: the first stage
    stage_id: Option<Uuid>,
    #[serde(default)]
    value_minor: i64,
    #[serde(default)]
    source: String,
    /// default (a new deal): whoever adds it
    owner_id: Option<Uuid>,
    expected_on: Option<NaiveDate>,
    #[serde(default)]
    note: String,
}

/// A deal checked against its workspace: the company, the person, the stage and the owner are of it; a person without a company gives theirs.
struct Checked {
    title: String,
    company_id: Option<Uuid>,
    person_id: Option<Uuid>,
    stage_id: Uuid,
    value_minor: i64,
    source: String,
    owner_id: Option<Uuid>,
    expected_on: Option<NaiveDate>,
    note: String,
}

async fn check(tx: &mut sqlx::PgConnection, s: &Scope, b: Input) -> ApiResult<Checked> {
    let title = b.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 200 {
        return Err(ApiError::bad_request("A title is 1 to 200 characters"));
    }
    let source = b.source.trim().to_string();
    if source.chars().count() > 60 {
        return Err(ApiError::bad_request("A source is at most 60 characters"));
    }
    let note = b.note.trim().to_string();
    if note.chars().count() > 2000 {
        return Err(ApiError::bad_request("A note is at most 2000 characters"));
    }
    let mut company_id = b.company_id;
    if let Some(id) = company_id {
        let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM contacts_companies WHERE id = $1 AND workspace_id = $2)").bind(id).bind(s.workspace_id).fetch_one(&mut *tx).await?;
        if !ok {
            return Err(ApiError::bad_request("Unknown company"));
        }
    }
    if let Some(id) = b.person_id {
        let company: Option<Option<Uuid>> =
            sqlx::query_scalar("SELECT company_id FROM contacts WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).fetch_optional(&mut *tx).await?;
        let Some(company) = company else { return Err(ApiError::bad_request("Unknown person")) };
        company_id = company_id.or(company);
    }
    let stages = ensure_stages(&mut *tx, s.workspace_id).await?;
    let stage_id = match b.stage_id {
        Some(id) if stages.contains(&id) => id,
        Some(_) => return Err(ApiError::bad_request("Unknown stage")),
        None => stages[0],
    };
    if let Some(id) = b.owner_id {
        let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2)").bind(s.workspace_id).bind(id).fetch_one(&mut *tx).await?;
        if !ok {
            return Err(ApiError::bad_request("The owner is not a member of the workspace"));
        }
    }
    Ok(Checked { title, company_id, person_id: b.person_id, stage_id, value_minor: b.value_minor.max(0), source, owner_id: b.owner_id, expected_on: b.expected_on, note })
}

/// What every event of a deal carries.
fn payload(id: Uuid, d: &Checked) -> Value {
    json!({ "id": id, "name": d.title, "company_id": d.company_id, "person_id": d.person_id, "value_minor": d.value_minor, "owner_id": d.owner_id })
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<Input>) -> ApiResult<Response> {
    s.require("deals.write")?;
    let mut tx = state.db.begin().await?;
    let mut d = check(&mut tx, &s, b).await?;
    d.owner_id = d.owner_id.or(Some(s.viewer.id));
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO deals (workspace_id, title, company_id, person_id, stage_id, value_minor, source, owner_id, expected_on, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(&d.title)
    .bind(d.company_id)
    .bind(d.person_id)
    .bind(d.stage_id)
    .bind(d.value_minor)
    .bind(&d.source)
    .bind(d.owner_id)
    .bind(d.expected_on)
    .bind(&d.note)
    .bind(s.viewer.id)
    .fetch_one(&mut *tx)
    .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.created", payload(id, &d)).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(fetch(&state.db, s.workspace_id, id).await?)).into_response())
}

/// Changes every field of a deal; the stage only while it is open.
async fn update(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<Input>) -> ApiResult<Json<Deal>> {
    s.require("deals.write")?;
    let before = fetch(&state.db, s.workspace_id, id).await?;
    let mut tx = state.db.begin().await?;
    let stage_given = b.stage_id.is_some();
    let d = check(&mut tx, &s, b).await?;
    // a deal that is closed keeps the stage it was closed in; a request without a stage keeps the current one
    let stage_id = if before.status == "open" && stage_given { Some(d.stage_id) } else { before.stage_id };
    sqlx::query(
        "UPDATE deals SET title = $3, company_id = $4, person_id = $5, stage_id = $6, value_minor = $7, source = $8, owner_id = $9, expected_on = $10,
                note = $11, updated_at = now() WHERE workspace_id = $1 AND id = $2",
    )
    .bind(s.workspace_id)
    .bind(id)
    .bind(&d.title)
    .bind(d.company_id)
    .bind(d.person_id)
    .bind(stage_id)
    .bind(d.value_minor)
    .bind(&d.source)
    .bind(d.owner_id.or(before.owner_id))
    .bind(d.expected_on)
    .bind(&d.note)
    .execute(&mut *tx)
    .await?;
    if stage_id != before.stage_id {
        let mut p = payload(id, &d);
        p["stage_id"] = json!(stage_id);
        p["from_stage_id"] = json!(before.stage_id);
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.stage.changed", p).await?;
    }
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// The open deal, or 409.
async fn open_deal(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Deal> {
    let d = fetch(db, workspace_id, id).await?;
    if d.status != "open" {
        return Err(ApiError::conflict("The deal is closed"));
    }
    Ok(d)
}

fn closed_payload(d: &Deal) -> Value {
    json!({ "id": d.id, "name": d.title, "company_id": d.company_id, "person_id": d.person_id, "value_minor": d.value_minor, "owner_id": d.owner_id })
}

/// Won: other modules may react to `deals.won` (the agency offers a project, invoices a first invoice).
async fn win(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Deal>> {
    s.require("deals.write")?;
    let d = open_deal(&state.db, s.workspace_id, id).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE deals SET status = 'won', lost_reason = '', closed_at = now(), updated_at = now() WHERE id = $1").bind(id).execute(&mut *tx).await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.won", closed_payload(&d)).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

#[derive(Deserialize)]
struct LoseInput {
    #[serde(default)]
    reason: String,
}

async fn lose(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<LoseInput>) -> ApiResult<Json<Deal>> {
    s.require("deals.write")?;
    let d = open_deal(&state.db, s.workspace_id, id).await?;
    let reason: String = b.reason.trim().chars().take(500).collect();
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE deals SET status = 'lost', lost_reason = $2, closed_at = now(), updated_at = now() WHERE id = $1").bind(id).bind(&reason).execute(&mut *tx).await?;
    let mut p = closed_payload(&d);
    p["reason"] = json!(reason);
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.lost", p).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// Opens a closed deal again, in the stage it was closed in (the first stage when that one is gone).
async fn reopen(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Deal>> {
    s.require("deals.write")?;
    let d = fetch(&state.db, s.workspace_id, id).await?;
    if d.status == "open" {
        return Err(ApiError::conflict("The deal is open"));
    }
    let mut tx = state.db.begin().await?;
    let stages = ensure_stages(&mut tx, s.workspace_id).await?;
    let stage = d.stage_id.filter(|x| stages.contains(x)).unwrap_or(stages[0]);
    sqlx::query("UPDATE deals SET status = 'open', stage_id = $2, lost_reason = '', closed_at = NULL, updated_at = now() WHERE id = $1").bind(id).bind(stage).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("deals.delete")?;
    let mut tx = state.db.begin().await?;
    let title: Option<String> = sqlx::query_scalar("DELETE FROM deals WHERE workspace_id = $1 AND id = $2 RETURNING title").bind(s.workspace_id).bind(id).fetch_optional(&mut *tx).await?;
    let title = title.ok_or_else(|| ApiError::not_found("Deal"))?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "deals.deleted", json!({ "id": id, "name": title })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, sqlx::FromRow)]
struct Summary {
    open: i64,
    open_value_minor: i64,
    /// the open value times the probability of each deal's stage
    weighted_value_minor: i64,
    overdue: i64,
    won_month: i64,
    won_month_value_minor: i64,
    lost_month: i64,
}

/// The numbers of the pipeline (`company_id`: of one company only), for its header and the dashboard widget.
async fn summary(State(state): State<AppState>, s: Scope, Query(f): Query<Filter>) -> ApiResult<Json<Summary>> {
    s.require("deals.read")?;
    let month = "date_trunc('month', now())";
    Ok(Json(
        sqlx::query_as(&format!(
            "SELECT count(*) FILTER (WHERE d.status = 'open') AS open,
                    COALESCE(sum(d.value_minor) FILTER (WHERE d.status = 'open'), 0)::bigint AS open_value_minor,
                    COALESCE(sum(d.value_minor * COALESCE(st.probability, 0) / 100) FILTER (WHERE d.status = 'open'), 0)::bigint AS weighted_value_minor,
                    count(*) FILTER (WHERE d.status = 'open' AND d.expected_on < CURRENT_DATE) AS overdue,
                    count(*) FILTER (WHERE d.status = 'won' AND d.closed_at >= {month}) AS won_month,
                    COALESCE(sum(d.value_minor) FILTER (WHERE d.status = 'won' AND d.closed_at >= {month}), 0)::bigint AS won_month_value_minor,
                    count(*) FILTER (WHERE d.status = 'lost' AND d.closed_at >= {month}) AS lost_month
             FROM deals d LEFT JOIN deal_stages st ON st.id = d.stage_id
             WHERE d.workspace_id = $1 AND ($2::uuid IS NULL OR d.company_id = $2)"
        ))
        .bind(s.workspace_id)
        .bind(f.company_id)
        .fetch_one(&state.db)
        .await?,
    ))
}

// --- seed -----------------------------------------------------------------------------------------------------------------------------------------------

/// The default stages and these deals in a workspace, spread over its companies (by name) and owned by `owner_id`; nothing when it has deals already.
/// Inserted directly: no events.
pub async fn seed_demo(tx: &mut sqlx::PgConnection, workspace_id: Uuid, owner_id: Uuid, deals: &[SeedDeal]) -> ApiResult<()> {
    let any: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM deals WHERE workspace_id = $1)").bind(workspace_id).fetch_one(&mut *tx).await?;
    if any {
        return Ok(());
    }
    let stages = ensure_stages(&mut *tx, workspace_id).await?;
    let companies: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM contacts_companies WHERE workspace_id = $1 ORDER BY lower(name)").bind(workspace_id).fetch_all(&mut *tx).await?;
    for (i, (title, stage, value, source, days)) in deals.iter().enumerate() {
        let (status, stage_id) = match stage {
            None => ("won", stages.last().copied()),
            Some(-1) => ("lost", stages.get(1).copied()),
            Some(n) => ("open", stages.get(usize::try_from(*n).unwrap_or(0)).copied().or(stages.first().copied())),
        };
        let company = if companies.is_empty() { None } else { Some(companies[i % companies.len()]) };
        // the first person of the company, if any
        let person: Option<Uuid> = match company {
            Some(c) => sqlx::query_scalar("SELECT id FROM contacts WHERE company_id = $1 ORDER BY created_at LIMIT 1").bind(c).fetch_optional(&mut *tx).await?,
            None => None,
        };
        sqlx::query(
            "INSERT INTO deals (workspace_id, title, company_id, person_id, stage_id, status, value_minor, source, owner_id, expected_on, lost_reason, closed_at, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_DATE + $10::int, $11, CASE WHEN $6 = 'open' THEN NULL ELSE now() END, $9)",
        )
        .bind(workspace_id)
        .bind(title)
        .bind(company)
        .bind(person)
        .bind(stage_id)
        .bind(status)
        .bind(value * 100)
        .bind(source)
        .bind(owner_id)
        .bind(i32::try_from(*days).unwrap_or(0))
        .bind(if status == "lost" { "The budget went to another supplier" } else { "" })
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}
