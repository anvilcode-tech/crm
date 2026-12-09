//! Agency: AnvilCRM for a web development studio (see `../README.md`). Development projects of the core's companies, done by a team of the core, through
//! the workspace's own stages (Tech docs, Design, MVP, E2E, Deploy, Support by default), each stage owned by a position; the director sees every project,
//! the late ones first, per team. Depends on `anvilcrm-sdk` only; its foreign keys go only to the core (the star rule of docs/modules.md). The sales
//! pipeline is the deals module's: a won deal starts a project (`deal_id`, a loose link).
//!
//! | part of the contract | here |
//! | --- | --- |
//! | migrations | `0001_agency.sql`; `0002_core_companies_stages.sql` (companies of the core, teams, the stage template, clients and leads moved out) |
//! | record kinds | `agency.project`, `agency.stage` (one stage of a project: tasks link to it) |
//! | workspace permissions | `agency.read` (every role), `agency.manage` (owner, admin: projects, stages, the template) |
//! | routes (`/api/agency`) | `overview`, `people`, `projects`, `projects/{id}`, `stages/{id}`, `template` (see the handlers) |
//! | events out | `agency.project.created` {id, name, company_id, manager_id, team_id, budget_minor, deal_id}; `agency.stage.started` {id, name, project_id, stage, owner_id, due_on}; `agency.stage.done` {id, project_id, stage} |
//! | counters | `agency_projects` |
//! | demo data | the example studio: 10 client companies with 5 projects each at every stage ([`seed_agency`]) |
use anvilcrm_sdk::chrono::{Days, NaiveDate};
use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub struct Agency;

const KINDS: [&str; 3] = ["site", "web_app", "mobile_app"];

/// The template a workspace starts with: (name, the position that owns it, weight, optional).
pub const DEFAULT_TEMPLATE: [(&str, &str, i16, bool); 6] = [
    ("Tech docs", "Analyst", 1, false),
    ("Design", "Designer", 2, false),
    ("MVP", "Backend", 4, false),
    ("E2E", "QA engineer", 2, false),
    ("Deploy", "DevOps", 1, false),
    ("Support", "Project manager", 2, true),
];

#[async_trait]
impl Module for Agency {
    fn id(&self) -> &'static str {
        "agency"
    }
    fn label(&self) -> &'static str {
        "Agency"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_agency.sql", 2 => "0002_core_companies_stages.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "agency.read", label: "See the projects of the agency", default_roles: &Role::ALL },
            Permission { code: "agency.manage", label: "Add projects, give them teams, mark stages done, change the stage template", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(
            Router::new()
                .route("/overview", get(overview))
                .route("/people", get(people))
                .route("/projects", get(list_projects).post(create_project))
                .route("/projects/{id}", get(get_project).put(update_project))
                .route("/stages/{id}", get(get_stage).put(update_stage))
                .route("/template", get(get_template).put(save_template)),
        )
    }
    fn record_kinds(&self) -> Vec<RecordKind> {
        vec![
            RecordKind {
                kind: "agency.project",
                label: "Project",
                plural: "Projects",
                route: "/app/agency/projects/{id}",
                permission: "agency.read",
                titles_sql: "SELECT p.id, p.name AS title, COALESCE(c.name, '') AS subtitle FROM agency_projects p LEFT JOIN contacts_companies c ON c.id = p.company_id
                              WHERE p.workspace_id = $1 AND p.id = ANY($2)",
                search_sql: "SELECT p.id, p.name AS title, COALESCE(c.name, '') AS subtitle FROM agency_projects p LEFT JOIN contacts_companies c ON c.id = p.company_id
                              WHERE p.workspace_id = $1 AND (p.name ILIKE $2 OR c.name ILIKE $2) ORDER BY lower(p.name) LIMIT $3",
            },
            RecordKind {
                kind: "agency.stage",
                label: "Project stage",
                plural: "Project stages",
                route: "/app/agency/stages/{id}",
                permission: "agency.read",
                titles_sql: "SELECT s.id, s.name AS title, p.name AS subtitle FROM agency_stages s JOIN agency_projects p ON p.id = s.project_id
                              WHERE p.workspace_id = $1 AND s.id = ANY($2)",
                search_sql: "SELECT s.id, s.name AS title, p.name AS subtitle FROM agency_stages s JOIN agency_projects p ON p.id = s.project_id
                              WHERE p.workspace_id = $1 AND s.done_at IS NULL AND (s.name ILIKE $2 OR p.name ILIKE $2) ORDER BY lower(p.name), s.position LIMIT $3",
            },
        ]
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "agency_projects", label: "Projects", table: "agency_projects" })]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        seed_agency(tx, demo.workspace_id, demo.owner_id).await
    }
}

fn today() -> NaiveDate {
    Utc::now().date_naive()
}

fn add_days(d: NaiveDate, n: i64) -> NaiveDate {
    if n >= 0 { d.checked_add_days(Days::new(n.unsigned_abs())) } else { d.checked_sub_days(Days::new(n.unsigned_abs())) }.unwrap_or(d)
}

async fn ensure_member(db: &mut sqlx::PgConnection, workspace_id: Uuid, user: Option<Uuid>) -> ApiResult<()> {
    let Some(user) = user else { return Ok(()) };
    let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2)")
        .bind(workspace_id)
        .bind(user)
        .fetch_one(&mut *db)
        .await?;
    if ok { Ok(()) } else { Err(ApiError::bad_request("The person is not a member of this workspace")) }
}

/// The row exists in this workspace (`table` is one of the core's: `contacts_companies`, `workspace_teams`, `workspace_positions`).
async fn ensure_in(db: &mut sqlx::PgConnection, table: &str, workspace_id: Uuid, id: Option<Uuid>, what: &str) -> ApiResult<()> {
    let Some(id) = id else { return Ok(()) };
    let ok: bool = sqlx::query_scalar(&format!("SELECT EXISTS (SELECT 1 FROM {table} WHERE id = $1 AND workspace_id = $2)")).bind(id).bind(workspace_id).fetch_one(&mut *db).await?;
    if ok { Ok(()) } else { Err(ApiError::bad_request(format!("Unknown {what}"))) }
}

fn check_name(v: &str, what: &str) -> ApiResult<String> {
    let v = v.trim();
    if v.is_empty() || v.chars().count() > 200 {
        return Err(ApiError::bad_request(format!("{what} is 1 to 200 characters")));
    }
    Ok(v.to_owned())
}

fn check_dates(starts_on: NaiveDate, due_on: NaiveDate) -> ApiResult<()> {
    if due_on < add_days(starts_on, 6) {
        return Err(ApiError::bad_request("The due date is at least a week after the start"));
    }
    Ok(())
}

// --- the stage template ---------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow, Clone)]
struct TemplateStage {
    id: Uuid,
    name: String,
    position: i16,
    owner_position_id: Option<Uuid>,
    owner_position: Option<String>,
    weight: i16,
    optional: bool,
}

/// The template of a workspace; one without any gets [`DEFAULT_TEMPLATE`] (each stage owned by the position of that name, when the workspace has it).
async fn ensure_template(db: &mut sqlx::PgConnection, workspace_id: Uuid) -> ApiResult<Vec<TemplateStage>> {
    let sql = "SELECT t.id, t.name, t.position, t.owner_position_id, ps.name AS owner_position, t.weight, t.optional
                 FROM agency_stage_template t LEFT JOIN workspace_positions ps ON ps.id = t.owner_position_id
                WHERE t.workspace_id = $1 ORDER BY t.position";
    let rows: Vec<TemplateStage> = sqlx::query_as(sql).bind(workspace_id).fetch_all(&mut *db).await?;
    if !rows.is_empty() {
        return Ok(rows);
    }
    for (i, (name, owner, weight, optional)) in DEFAULT_TEMPLATE.iter().enumerate() {
        sqlx::query(
            "INSERT INTO agency_stage_template (workspace_id, name, position, owner_position_id, weight, optional)
             VALUES ($1, $2, $3, (SELECT id FROM workspace_positions WHERE workspace_id = $1 AND lower(name) = lower($4) LIMIT 1), $5, $6)",
        )
        .bind(workspace_id)
        .bind(name)
        .bind(i16::try_from(i + 1).unwrap_or(1))
        .bind(owner)
        .bind(weight)
        .bind(optional)
        .execute(&mut *db)
        .await?;
    }
    Ok(sqlx::query_as(sql).bind(workspace_id).fetch_all(&mut *db).await?)
}

async fn get_template(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<TemplateStage>>> {
    s.require("agency.read")?;
    let mut conn = state.db.acquire().await?;
    Ok(Json(ensure_template(&mut conn, s.workspace_id).await?))
}

#[derive(Deserialize)]
struct TemplateInput {
    name: String,
    owner_position_id: Option<Uuid>,
    #[serde(default = "one")]
    weight: i16,
    #[serde(default)]
    optional: bool,
}

const fn one() -> i16 {
    1
}

/// Replaces the template with this list, in this order. Projects keep the stages they were made with; new projects get the new ones.
async fn save_template(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<Vec<TemplateInput>>) -> ApiResult<Json<Vec<TemplateStage>>> {
    s.require("agency.manage")?;
    if b.is_empty() || b.len() > 12 {
        return Err(ApiError::bad_request("A template has 1 to 12 stages"));
    }
    let mut names = std::collections::HashSet::new();
    let mut tx = state.db.begin().await?;
    for st in &b {
        let name = st.name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err(ApiError::bad_request("A stage name is 1 to 60 characters"));
        }
        if !names.insert(name.to_lowercase()) {
            return Err(ApiError::bad_request("Two stages have the same name"));
        }
        if !(1..=12).contains(&st.weight) {
            return Err(ApiError::bad_request("A weight is 1 to 12"));
        }
        ensure_in(&mut tx, "workspace_positions", s.workspace_id, st.owner_position_id, "position").await?;
    }
    if b.iter().all(|st| st.optional) {
        return Err(ApiError::bad_request("At least one stage is not optional"));
    }
    sqlx::query("DELETE FROM agency_stage_template WHERE workspace_id = $1").bind(s.workspace_id).execute(&mut *tx).await?;
    for (i, st) in b.iter().enumerate() {
        sqlx::query("INSERT INTO agency_stage_template (workspace_id, name, position, owner_position_id, weight, optional) VALUES ($1, $2, $3, $4, $5, $6)")
            .bind(s.workspace_id)
            .bind(st.name.trim())
            .bind(i16::try_from(i + 1).unwrap_or(1))
            .bind(st.owner_position_id)
            .bind(st.weight)
            .bind(st.optional)
            .execute(&mut *tx)
            .await?;
    }
    let rows = ensure_template(&mut tx, s.workspace_id).await?;
    tx.commit().await?;
    Ok(Json(rows))
}

/// The start and due date of every stage: the time of the project split by the weights.
fn stage_dates(starts_on: NaiveDate, due_on: NaiveDate, weights: &[i16]) -> Vec<(NaiveDate, NaiveDate)> {
    let n = weights.len().max(1);
    let total = (due_on - starts_on).num_days().max(i64::try_from(n).unwrap_or(1));
    let sum: i64 = weights.iter().map(|w| i64::from(*w)).sum::<i64>().max(1);
    let mut out = Vec::with_capacity(n);
    let (mut at, mut acc) = (0i64, 0i64);
    for (i, w) in weights.iter().enumerate() {
        acc += i64::from(*w);
        let end = if i + 1 == weights.len() { total } else { acc * total / sum };
        out.push((add_days(starts_on, at), add_days(starts_on, end)));
        at = end;
    }
    out
}

/// A project for [`insert_project`].
pub struct NewProjectRow<'a> {
    pub workspace_id: Uuid,
    pub company_id: Option<Uuid>,
    pub name: &'a str,
    pub kind: &'a str,
    pub manager_id: Option<Uuid>,
    pub team_id: Option<Uuid>,
    pub budget_minor: i64,
    pub starts_on: NaiveDate,
    pub due_on: NaiveDate,
    pub deal_id: Option<Uuid>,
    /// how many stages are done from the start (the demo data)
    pub done: usize,
}

/// A new project with the stages of the workspace's template. Returns the project and its first open stage (to announce it).
pub async fn insert_project(tx: &mut sqlx::PgConnection, p: &NewProjectRow<'_>) -> ApiResult<(Uuid, Option<Uuid>)> {
    let template = ensure_template(&mut *tx, p.workspace_id).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO agency_projects (workspace_id, company_id, name, kind, manager_id, team_id, budget_minor, starts_on, due_on, deal_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
    )
    .bind(p.workspace_id)
    .bind(p.company_id)
    .bind(p.name)
    .bind(p.kind)
    .bind(p.manager_id)
    .bind(p.team_id)
    .bind(p.budget_minor)
    .bind(p.starts_on)
    .bind(p.due_on)
    .bind(p.deal_id)
    .fetch_one(&mut *tx)
    .await?;
    let weights: Vec<i16> = template.iter().map(|t| t.weight).collect();
    let mut first_open = None;
    for (i, (t, (s, d))) in template.iter().zip(stage_dates(p.starts_on, p.due_on, &weights)).enumerate() {
        let done_at = (i < p.done).then(|| d.and_hms_opt(17, 0, 0).map(|x| x.and_utc())).flatten();
        let sid: Uuid = sqlx::query_scalar(
            "INSERT INTO agency_stages (project_id, name, position, owner_position_id, optional, starts_on, due_on, done_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
        )
        .bind(id)
        .bind(&t.name)
        .bind(t.position)
        .bind(t.owner_position_id)
        .bind(t.optional)
        .bind(s)
        .bind(d)
        .bind(done_at)
        .fetch_one(&mut *tx)
        .await?;
        if done_at.is_none() && first_open.is_none() {
            first_open = Some(sid);
        }
    }
    Ok((id, first_open))
}

// --- people ---------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct Person {
    id: Uuid,
    name: String,
    email: String,
    role: String,
    position: Option<String>,
}

/// The members of the workspace with their positions, for the pickers of a manager or a stage owner.
async fn people(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Person>>> {
    s.require("agency.read")?;
    Ok(Json(
        sqlx::query_as(
            "SELECT u.id, u.name, u.email, m.role, ps.name AS position FROM workspace_members m JOIN users u ON u.id = m.user_id
               LEFT JOIN workspace_positions ps ON ps.id = m.position_id WHERE m.workspace_id = $1 ORDER BY u.name",
        )
        .bind(s.workspace_id)
        .fetch_all(&state.db)
        .await?,
    ))
}

// --- projects -------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct ProjectRow {
    id: Uuid,
    name: String,
    kind: String,
    company_id: Option<Uuid>,
    company: Option<String>,
    manager_id: Option<Uuid>,
    manager: Option<String>,
    team_id: Option<Uuid>,
    team: Option<String>,
    deal_id: Option<Uuid>,
    budget_minor: i64,
    starts_on: NaiveDate,
    due_on: NaiveDate,
    /// the name of the stage the project is in (the first not done), `done` when all are
    stage: String,
    stage_due_on: Option<NaiveDate>,
    stages_done: i32,
    stages_total: i32,
    late: bool,
    days_late: i32,
}

/// The projects with their current stage and whether they are late (the current stage or the project past its date; an optional stage is never late).
/// `$1` is the workspace; the filters are `$2` company, `$3` manager, `$4` team, `$5` stage name, `$6` late only, `$7` project, `$8` deal.
const PROJECTS: &str = "
WITH cur AS (
  SELECT DISTINCT ON (st.project_id) st.project_id, st.name, st.optional, st.due_on
  FROM agency_stages st WHERE st.done_at IS NULL ORDER BY st.project_id, st.position
), cnt AS (
  SELECT project_id, count(*) FILTER (WHERE done_at IS NOT NULL)::int AS done, count(*)::int AS total FROM agency_stages GROUP BY project_id
), p AS (
  SELECT p.id, p.name, p.kind, p.company_id, c.name AS company, p.manager_id, u.name AS manager, p.team_id, t.name AS team, p.deal_id, p.budget_minor,
    p.starts_on, p.due_on, COALESCE(cur.name, 'done') AS stage, cur.due_on AS stage_due_on, COALESCE(cnt.done, 0) AS stages_done, COALESCE(cnt.total, 0) AS stages_total,
    COALESCE(NOT cur.optional AND (cur.due_on < CURRENT_DATE OR p.due_on < CURRENT_DATE), false) AS late,
    CASE WHEN NOT cur.optional THEN GREATEST(CURRENT_DATE - cur.due_on, CURRENT_DATE - p.due_on, 0) ELSE 0 END AS days_late
  FROM agency_projects p
  LEFT JOIN contacts_companies c ON c.id = p.company_id
  LEFT JOIN users u ON u.id = p.manager_id
  LEFT JOIN workspace_teams t ON t.id = p.team_id
  LEFT JOIN cur ON cur.project_id = p.id
  LEFT JOIN cnt ON cnt.project_id = p.id
  WHERE p.workspace_id = $1
)
SELECT * FROM p
WHERE ($2::uuid IS NULL OR company_id = $2) AND ($3::uuid IS NULL OR manager_id = $3) AND ($4::uuid IS NULL OR team_id = $4)
  AND ($5::text IS NULL OR stage = $5) AND (NOT $6 OR late) AND ($7::uuid IS NULL OR id = $7) AND ($8::uuid IS NULL OR deal_id = $8)
ORDER BY late DESC, days_late DESC, due_on, name";

#[derive(Deserialize, Default)]
struct ProjectFilter {
    company: Option<Uuid>,
    manager: Option<Uuid>,
    team: Option<Uuid>,
    stage: Option<String>,
    deal: Option<Uuid>,
    #[serde(default)]
    late: bool,
}

async fn fetch_projects(db: &sqlx::PgPool, workspace_id: Uuid, f: &ProjectFilter, id: Option<Uuid>) -> ApiResult<Vec<ProjectRow>> {
    let stage = f.stage.as_deref().filter(|s| !s.is_empty());
    Ok(sqlx::query_as(PROJECTS).bind(workspace_id).bind(f.company).bind(f.manager).bind(f.team).bind(stage).bind(f.late).bind(id).bind(f.deal).fetch_all(db).await?)
}

/// Late first (the latest first), then by due date.
async fn list_projects(State(state): State<AppState>, s: Scope, Query(f): Query<ProjectFilter>) -> ApiResult<Json<Vec<ProjectRow>>> {
    s.require("agency.read")?;
    Ok(Json(fetch_projects(&state.db, s.workspace_id, &f, None).await?))
}

#[derive(Serialize, sqlx::FromRow)]
struct StageRow {
    id: Uuid,
    name: String,
    position: i16,
    owner_position_id: Option<Uuid>,
    owner_position: Option<String>,
    /// the person chosen for the stage, else the member of the project's team with the owner position
    owner_id: Option<Uuid>,
    owner: Option<String>,
    /// true when `owner_id` was chosen, false when it comes from the team
    owner_chosen: bool,
    optional: bool,
    starts_on: NaiveDate,
    due_on: NaiveDate,
    done_at: Option<DateTime<Utc>>,
    current: bool,
    late: bool,
}

const STAGES: &str = "
SELECT s.id, s.name, s.position, s.owner_position_id, ps.name AS owner_position,
       COALESCE(s.owner_id, tm.user_id) AS owner_id, u.name AS owner, s.owner_id IS NOT NULL AS owner_chosen, s.optional, s.starts_on, s.due_on, s.done_at,
       s.done_at IS NULL AND s.position = (SELECT min(x.position) FROM agency_stages x WHERE x.project_id = s.project_id AND x.done_at IS NULL) AS current,
       s.done_at IS NULL AND NOT s.optional AND s.due_on < CURRENT_DATE AS late
  FROM agency_stages s
  JOIN agency_projects p ON p.id = s.project_id
  LEFT JOIN workspace_positions ps ON ps.id = s.owner_position_id
  LEFT JOIN LATERAL (
    SELECT tmm.user_id FROM workspace_team_members tmm JOIN workspace_members m ON m.user_id = tmm.user_id AND m.workspace_id = p.workspace_id
     WHERE tmm.team_id = p.team_id AND m.position_id = s.owner_position_id ORDER BY tmm.user_id LIMIT 1
  ) tm ON s.owner_id IS NULL
  LEFT JOIN users u ON u.id = COALESCE(s.owner_id, tm.user_id)";

#[derive(Serialize, sqlx::FromRow)]
struct TeamMember {
    id: Uuid,
    name: String,
    position: Option<String>,
}

async fn get_project(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    s.require("agency.read")?;
    let project = fetch_projects(&state.db, s.workspace_id, &ProjectFilter::default(), Some(id)).await?.pop().ok_or_else(|| ApiError::not_found("Project"))?;
    let stages: Vec<StageRow> = sqlx::query_as(&format!("{STAGES} WHERE s.project_id = $1 ORDER BY s.position")).bind(id).fetch_all(&state.db).await?;
    let team: Vec<TeamMember> = sqlx::query_as(
        "SELECT u.id, u.name, ps.name AS position FROM workspace_team_members tm JOIN users u ON u.id = tm.user_id
           JOIN workspace_members m ON m.user_id = tm.user_id AND m.workspace_id = $2 LEFT JOIN workspace_positions ps ON ps.id = m.position_id
          WHERE tm.team_id = $1 ORDER BY ps.sort NULLS LAST, u.name",
    )
    .bind(project.team_id)
    .bind(s.workspace_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(json!({ "project": project, "stages": stages, "team": team })))
}

#[derive(Deserialize)]
struct NewProject {
    company_id: Uuid,
    name: String,
    kind: String,
    manager_id: Option<Uuid>,
    team_id: Option<Uuid>,
    #[serde(default)]
    budget_minor: i64,
    starts_on: NaiveDate,
    due_on: NaiveDate,
    /// the won deal it comes from (`deals.deal`); one project per deal
    deal_id: Option<Uuid>,
}

/// Announces the stage that is now current: tasks makes a task of it for its owner.
async fn stage_started(tx: &mut sqlx::PgConnection, workspace_id: Uuid, actor: Uuid, stage_id: Uuid) -> ApiResult<()> {
    let st: Option<(String, Uuid, String, Option<Uuid>, NaiveDate)> = sqlx::query_as(&format!(
        "SELECT x.name, p.id, p.name, x.owner_id, x.due_on FROM ({STAGES} WHERE s.id = $1) x JOIN agency_stages s2 ON s2.id = x.id JOIN agency_projects p ON p.id = s2.project_id"
    ))
    .bind(stage_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((stage, project_id, project, owner_id, due_on)) = st else { return Ok(()) };
    emit(
        &mut *tx,
        workspace_id,
        Some(actor),
        "agency.stage.started",
        json!({ "id": stage_id, "name": format!("{stage}: {project}"), "project_id": project_id, "stage": stage, "owner_id": owner_id, "due_on": due_on }),
    )
    .await?;
    Ok(())
}

async fn create_project(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<NewProject>) -> ApiResult<Response> {
    s.require("agency.manage")?;
    let name = check_name(&b.name, "A project name")?;
    if !KINDS.contains(&b.kind.as_str()) {
        return Err(ApiError::bad_request("Unknown kind of project"));
    }
    check_dates(b.starts_on, b.due_on)?;
    let mut tx = state.db.begin().await?;
    ensure_member(&mut tx, s.workspace_id, b.manager_id).await?;
    ensure_in(&mut tx, "contacts_companies", s.workspace_id, Some(b.company_id), "company").await?;
    ensure_in(&mut tx, "workspace_teams", s.workspace_id, b.team_id, "team").await?;
    if let Some(deal) = b.deal_id {
        anvilcrm_sdk::records::check_link(&mut tx, &state.registry, s.workspace_id, "deals.deal", Some(deal)).await?;
        let taken: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM agency_projects WHERE workspace_id = $1 AND deal_id = $2)").bind(s.workspace_id).bind(deal).fetch_one(&mut *tx).await?;
        if taken {
            return Err(ApiError::conflict("This deal already has a project"));
        }
    }
    let budget = b.budget_minor.max(0);
    let row = NewProjectRow {
        workspace_id: s.workspace_id,
        company_id: Some(b.company_id),
        name: &name,
        kind: &b.kind,
        manager_id: b.manager_id,
        team_id: b.team_id,
        budget_minor: budget,
        starts_on: b.starts_on,
        due_on: b.due_on,
        deal_id: b.deal_id,
        done: 0,
    };
    let (id, first) = insert_project(&mut tx, &row).await?;
    emit(
        &mut *tx,
        s.workspace_id,
        Some(s.viewer.id),
        "agency.project.created",
        json!({ "id": id, "name": name, "company_id": b.company_id, "manager_id": b.manager_id, "team_id": b.team_id, "budget_minor": budget, "deal_id": b.deal_id }),
    )
    .await?;
    if let Some(first) = first {
        stage_started(&mut tx, s.workspace_id, s.viewer.id, first).await?;
    }
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))).into_response())
}

#[derive(Deserialize)]
struct ProjectInput {
    name: String,
    kind: String,
    manager_id: Option<Uuid>,
    team_id: Option<Uuid>,
    #[serde(default)]
    budget_minor: i64,
}

/// Renames a project, changes its kind, budget, manager or team (the owners of its stages follow the team).
async fn update_project(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<ProjectInput>) -> ApiResult<StatusCode> {
    s.require("agency.manage")?;
    let name = check_name(&b.name, "A project name")?;
    if !KINDS.contains(&b.kind.as_str()) {
        return Err(ApiError::bad_request("Unknown kind of project"));
    }
    let mut tx = state.db.begin().await?;
    ensure_member(&mut tx, s.workspace_id, b.manager_id).await?;
    ensure_in(&mut tx, "workspace_teams", s.workspace_id, b.team_id, "team").await?;
    let done = sqlx::query("UPDATE agency_projects SET name = $3, kind = $4, manager_id = $5, team_id = $6, budget_minor = $7 WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(s.workspace_id)
        .bind(&name)
        .bind(&b.kind)
        .bind(b.manager_id)
        .bind(b.team_id)
        .bind(b.budget_minor.max(0))
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Project"));
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The stage of this workspace: `(project_id, position)`.
async fn find_stage(db: &mut sqlx::PgConnection, workspace_id: Uuid, id: Uuid) -> ApiResult<(Uuid, i16)> {
    sqlx::query_as("SELECT s.project_id, s.position FROM agency_stages s JOIN agency_projects p ON p.id = s.project_id WHERE s.id = $1 AND p.workspace_id = $2")
        .bind(id)
        .bind(workspace_id)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| ApiError::not_found("Stage"))
}

/// One stage with its project (the page `/app/agency/stages/{id}` of the record kind opens the project at it).
async fn get_stage(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    s.require("agency.read")?;
    let mut conn = state.db.acquire().await?;
    let (project_id, _) = find_stage(&mut conn, s.workspace_id, id).await?;
    let stage: StageRow = sqlx::query_as(&format!("{STAGES} WHERE s.id = $1")).bind(id).fetch_one(&mut *conn).await?;
    Ok(Json(json!({ "project_id": project_id, "stage": stage })))
}

#[derive(Deserialize)]
struct StageInput {
    done: Option<bool>,
    due_on: Option<NaiveDate>,
    /// a person for the stage; `null` (when `set_owner` is true) goes back to the member of the team with the owner position
    owner_id: Option<Uuid>,
    #[serde(default)]
    set_owner: bool,
}

/// Done marks this stage and every earlier one done (and announces the next one); not done reopens this stage and every later one. A new due date moves
/// this stage only. `set_owner` gives the stage a person (or takes the choice back).
async fn update_stage(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<StageInput>) -> ApiResult<StatusCode> {
    s.require("agency.manage")?;
    let mut tx = state.db.begin().await?;
    let (project_id, pos) = find_stage(&mut tx, s.workspace_id, id).await?;
    if let Some(due) = b.due_on {
        sqlx::query("UPDATE agency_stages SET due_on = GREATEST($2, starts_on) WHERE id = $1").bind(id).bind(due).execute(&mut *tx).await?;
    }
    if b.set_owner {
        ensure_member(&mut tx, s.workspace_id, b.owner_id).await?;
        sqlx::query("UPDATE agency_stages SET owner_id = $2 WHERE id = $1").bind(id).bind(b.owner_id).execute(&mut *tx).await?;
    }
    match b.done {
        Some(true) => {
            let closed: Vec<(Uuid, String)> =
                sqlx::query_as("UPDATE agency_stages SET done_at = now() WHERE project_id = $1 AND position <= $2 AND done_at IS NULL RETURNING id, name")
                    .bind(project_id)
                    .bind(pos)
                    .fetch_all(&mut *tx)
                    .await?;
            for (sid, name) in &closed {
                emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "agency.stage.done", json!({ "id": sid, "project_id": project_id, "stage": name })).await?;
            }
            let next: Option<Uuid> = sqlx::query_scalar("SELECT id FROM agency_stages WHERE project_id = $1 AND done_at IS NULL ORDER BY position LIMIT 1")
                .bind(project_id)
                .fetch_optional(&mut *tx)
                .await?;
            if let (false, Some(next)) = (closed.is_empty(), next) {
                stage_started(&mut tx, s.workspace_id, s.viewer.id, next).await?;
            }
        }
        Some(false) => {
            sqlx::query("UPDATE agency_stages SET done_at = NULL WHERE project_id = $1 AND position >= $2").bind(project_id).bind(pos).execute(&mut *tx).await?;
        }
        None => {}
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- overview -------------------------------------------------------------------------------------------------------------------------------------------

/// The director's tiles, the projects by stage (in the order of the template) and per team. The late projects themselves are `GET /projects?late=true`.
async fn overview(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Value>> {
    s.require("agency.read")?;
    let projects = fetch_projects(&state.db, s.workspace_id, &ProjectFilter::default(), None).await?;
    let mut conn = state.db.acquire().await?;
    let template = ensure_template(&mut conn, s.workspace_id).await?;
    let optional: Vec<&str> = template.iter().filter(|t| t.optional).map(|t| t.name.as_str()).collect();
    let in_work: Vec<&ProjectRow> = projects.iter().filter(|p| p.stage != "done" && !optional.contains(&p.stage.as_str())).collect();
    // stages of older projects that the template no longer has are counted under their own names, after the template's
    let mut names: Vec<String> = template.iter().map(|t| t.name.clone()).collect();
    for p in &projects {
        if p.stage != "done" && !names.contains(&p.stage) {
            names.push(p.stage.clone());
        }
    }
    names.push("done".into());
    let by_stage: Vec<Value> = names.iter().map(|st| json!({ "stage": st, "count": projects.iter().filter(|p| &p.stage == st).count() })).collect();
    let mut teams: Vec<(Option<Uuid>, Option<String>, usize, usize)> = Vec::new();
    for p in &in_work {
        if let Some(t) = teams.iter_mut().find(|t| t.0 == p.team_id) {
            t.2 += 1;
            t.3 += usize::from(p.late);
        } else {
            teams.push((p.team_id, p.team.clone(), 1, usize::from(p.late)));
        }
    }
    teams.sort_by(|a, b| b.3.cmp(&a.3).then(b.2.cmp(&a.2)));
    let companies = projects.iter().filter_map(|p| p.company_id).collect::<std::collections::HashSet<_>>().len();
    Ok(Json(json!({
        "tiles": {
            "projects_in_work": in_work.len(),
            "projects_late": projects.iter().filter(|p| p.late).count(),
            "projects_total": projects.len(),
            "budget_in_work_minor": in_work.iter().map(|p| p.budget_minor).sum::<i64>(),
            "clients": companies,
        },
        "projects_by_stage": by_stage,
        "teams": teams.iter().map(|(id, name, count, late)| json!({ "team_id": id, "team": name, "projects": count, "late": late })).collect::<Vec<_>>(),
    })))
}

// --- demo data ------------------------------------------------------------------------------------------------------------------------------------------

const DEMO_CLIENTS: [(&str, &str, &str); 10] = [
    ("Northwind Bakery", "Olivia Hart", "olivia@northwind.example"),
    ("Bluefin Logistics", "Marcus Lee", "marcus@bluefin.example"),
    ("Greenleaf Clinics", "Dr. Ana Ruiz", "ana@greenleaf.example"),
    ("Atlas Fitness", "Tom Becker", "tom@atlasfit.example"),
    ("Copperline Realty", "Grace Kim", "grace@copperline.example"),
    ("Harbor Books", "Liam Walsh", "liam@harborbooks.example"),
    ("Pinecrest School", "Nora Patel", "nora@pinecrest.example"),
    ("Summit Legal", "Daniel Ross", "daniel@summitlegal.example"),
    ("Lumen Energy", "Ivy Chen", "ivy@lumen.example"),
    ("Velvet Hotels", "Oscar Diaz", "oscar@velvethotels.example"),
];
const DEMO_PROJECTS: [(&str, &str, i64); 5] =
    [("Corporate site", "site", 9_000_000), ("Online store", "site", 18_000_000), ("Customer portal", "web_app", 32_000_000), ("Mobile app", "mobile_app", 45_000_000), ("Admin dashboard", "web_app", 24_000_000)];

/// The example studio in a workspace: 10 client companies (made in the core when missing, each with its contact person) with 5 projects each at every
/// stage (a quarter of them behind). The managers are the members of the workspace in turn; the mobile apps go to a team whose name has "mobile", the
/// rest to the first other team, when the workspace has teams.
pub async fn seed_agency(tx: &mut sqlx::PgConnection, workspace_id: Uuid, owner_id: Uuid) -> ApiResult<()> {
    let mut members: Vec<Uuid> = sqlx::query_scalar("SELECT user_id FROM workspace_members WHERE workspace_id = $1 ORDER BY joined_at, user_id").bind(workspace_id).fetch_all(&mut *tx).await?;
    if members.is_empty() {
        members.push(owner_id);
    }
    let teams: Vec<(Uuid, String)> = sqlx::query_as("SELECT id, name FROM workspace_teams WHERE workspace_id = $1 ORDER BY lower(name)").bind(workspace_id).fetch_all(&mut *tx).await?;
    let mobile = teams.iter().find(|t| t.1.to_lowercase().contains("mobile")).map(|t| t.0);
    let web = teams.iter().find(|t| Some(t.0) != mobile).map(|t| t.0).or(mobile);
    let template = ensure_template(&mut *tx, workspace_id).await?;
    let weights: Vec<i16> = template.iter().map(|t| t.weight).collect();
    let pick = |i: usize| members[i % members.len()];
    let today = today();
    for (ci, (name, contact, email)) in DEMO_CLIENTS.iter().enumerate() {
        let existing: Option<Uuid> = sqlx::query_scalar("SELECT id FROM contacts_companies WHERE workspace_id = $1 AND lower(name) = lower($2)").bind(workspace_id).bind(name).fetch_optional(&mut *tx).await?;
        let company_id = match existing {
            Some(id) => id,
            None => {
                let id: Uuid = sqlx::query_scalar(
                    "INSERT INTO contacts_companies (workspace_id, name, kind, email, created_by, created_at) VALUES ($1, $2, 'client', $3, $4, now() - make_interval(days => $5)) RETURNING id",
                )
                .bind(workspace_id)
                .bind(name)
                .bind(email)
                .bind(owner_id)
                .bind(i32::try_from(400 - ci * 30).unwrap_or(0))
                .fetch_one(&mut *tx)
                .await?;
                sqlx::query("INSERT INTO contacts (workspace_id, name, email, company_id, job_title, created_by) VALUES ($1, $2, $3, $4, 'Owner', $5)")
                    .bind(workspace_id)
                    .bind(contact)
                    .bind(email)
                    .bind(id)
                    .bind(owner_id)
                    .execute(&mut *tx)
                    .await?;
                id
            }
        };
        for (pi, (pname, kind, budget)) in DEMO_PROJECTS.iter().enumerate() {
            let k = ci * 5 + pi;
            let k64 = i64::try_from(k).unwrap_or(0);
            let duration = 90 + (k64 * 13) % 120;
            let started = 5 + (k64 * 37) % (duration + 60);
            let starts_on = add_days(today, -started);
            let due_on = add_days(starts_on, duration);
            // the stage the plan says the project is in today, then a quarter of the projects one stage behind
            let planned = stage_dates(starts_on, due_on, &weights).iter().take_while(|(_, d)| *d < today).count();
            let done = if k % 4 == 1 { planned.saturating_sub(1) } else { planned }.min(template.len());
            let pname = format!("{name}: {}", pname.to_lowercase());
            let row = NewProjectRow {
                workspace_id,
                company_id: Some(company_id),
                name: &pname,
                kind,
                manager_id: Some(pick(k)),
                team_id: if *kind == "mobile_app" { mobile } else { web },
                budget_minor: *budget + (k64 % 5) * 1_000_000,
                starts_on,
                due_on,
                deal_id: None,
                done,
            };
            insert_project(tx, &row).await?;
        }
    }
    Ok(())
}
