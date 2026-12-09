//! Reports: an extension package of AnvilCRM. It knows no other module: it reads the counters every module offers through the registry
//! ([`anvilcrm_sdk::StatSource`]) and counts the events of all modules (it subscribes to `*`).
//!
//! Routes (at `/api/reports`): `GET /summary` (JSON), `GET /summary.pdf` (the same as a PDF). Permission: `reports.view` (owner, admin).
mod pdf;

use anvilcrm_sdk::{prelude::*, ModuleInfo};
use anvilcrm_sdk::axum::http::header;
use serde::Serialize;

pub struct Reports;

/// How many days of activity a report covers.
pub const DAYS: i32 = 30;

#[async_trait]
impl Module for Reports {
    fn id(&self) -> &'static str {
        "reports"
    }
    fn label(&self) -> &'static str {
        "Reports"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_reports.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![Permission { code: "reports.view", label: "See reports", default_roles: &[Role::Owner, Role::Admin] }]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(Router::new().route("/summary", get(summary_json)).route("/summary.pdf", get(summary_pdf)))
    }
    fn subscribes(&self) -> &'static [&'static str] {
        &["*"]
    }
    async fn on_event(&self, state: &AppState, event: &Event) -> ApiResult<()> {
        let Some(ws) = event.workspace_id else { return Ok(()) };
        sqlx::query(
            "INSERT INTO report_activity (workspace_id, day, kind, count) VALUES ($1, $2::date, $3, 1)
             ON CONFLICT (workspace_id, day, kind) DO UPDATE SET count = report_activity.count + 1",
        )
        .bind(ws)
        .bind(event.created_at)
        .bind(&event.kind)
        .execute(&state.db)
        .await?;
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct Summary {
    pub workspace: String,
    pub generated_at: DateTime<Utc>,
    pub days: i32,
    pub modules: Vec<ModuleInfo>,
    pub counts: Vec<Count>,
    /// events per kind over the period, most frequent first
    pub activity: Vec<Activity>,
    /// events per day over the period (days without events are left out)
    pub per_day: Vec<Day>,
}

#[derive(Debug, Serialize)]
pub struct Count {
    pub key: String,
    pub label: String,
    pub count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Activity {
    pub kind: String,
    pub count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Day {
    pub day: anvilcrm_sdk::chrono::NaiveDate,
    pub count: i64,
}

pub async fn collect(state: &AppState, s: &Scope) -> ApiResult<Summary> {
    let workspace: String = sqlx::query_scalar("SELECT name FROM workspaces WHERE id = $1").bind(s.workspace_id).fetch_one(&state.db).await?;
    let mut counts = Vec::new();
    for source in state.registry.stats() {
        counts.push(Count { key: source.key().to_string(), label: source.label().to_string(), count: source.count(&state.db, s.workspace_id).await? });
    }
    let activity = sqlx::query_as(
        "SELECT kind, sum(count)::bigint AS count FROM report_activity WHERE workspace_id = $1 AND day > current_date - $2 GROUP BY kind ORDER BY 2 DESC, 1",
    )
    .bind(s.workspace_id)
    .bind(DAYS)
    .fetch_all(&state.db)
    .await?;
    let per_day = sqlx::query_as(
        "SELECT day, sum(count)::bigint AS count FROM report_activity WHERE workspace_id = $1 AND day > current_date - $2 GROUP BY day ORDER BY day",
    )
    .bind(s.workspace_id)
    .bind(DAYS)
    .fetch_all(&state.db)
    .await?;
    Ok(Summary { workspace, generated_at: Utc::now(), days: DAYS, modules: state.registry.info(), counts, activity, per_day })
}

async fn summary_json(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Summary>> {
    s.require("reports.view")?;
    Ok(Json(collect(&state, &s).await?))
}

async fn summary_pdf(State(state): State<AppState>, s: Scope) -> ApiResult<Response> {
    s.require("reports.view")?;
    let summary = collect(&state, &s).await?;
    let bytes = pdf::render(&summary).map_err(ApiError::internal)?;
    let file = format!("attachment; filename=\"anvilcrm-report-{}.pdf\"", summary.generated_at.format("%Y-%m-%d"));
    Ok(([(header::CONTENT_TYPE, "application/pdf".to_string()), (header::CONTENT_DISPOSITION, file)], bytes).into_response())
}
