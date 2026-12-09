//! Tasks: the tasks of a workspace, for any kind of business. A task has an assignee, a due date, a priority and a status (to do, in progress, done), and may
//! point at a record of another module by a loose link (`agency.project`, `contacts.company`, ...: a kind of the record registry, checked when stored; the name is
//! resolved by the UI): no foreign key and no `depends_on`. Depends on `anvilcrm-sdk` only.
//!
//! | part of the contract | here |
//! | --- | --- |
//! | migrations | `tasks` (`migrations/0001_tasks.sql`; `0002_no_link_label.sql`) |
//! | record kinds | `tasks.task` |
//! | workspace permissions | `tasks.read`, `tasks.write` (every role), `tasks.delete` (owner, admin; the author may delete their own) |
//! | routes (`/api/tasks`) | `GET /` (filters), `GET /summary`, `POST /`, `GET /{id}`, `PUT /{id}`, `DELETE /{id}` |
//! | events out | `tasks.created`, `tasks.assigned`, `tasks.done` |
//! | events in | `agency.project.created`: a kick-off task for the new project; `agency.stage.started`: a task for the owner of the stage that is now current (until its due date); `deals.created`: a task to call the deal back (loose links: without those modules nothing arrives) |
//! | a counter | `tasks` |
//! | demo data | eight tasks in a new demo workspace; [`insert_task`] for a seed that links tasks to its own records |
use anvilcrm_sdk::chrono::{Days, NaiveDate};
use anvilcrm_sdk::prelude::*;
use anvilcrm_sdk::records::check_link;
use serde::{Deserialize, Deserializer, Serialize};

pub struct Tasks;

const STATUSES: [&str; 3] = ["todo", "doing", "done"];
const PRIORITIES: [&str; 3] = ["low", "normal", "high"];

#[async_trait]
impl Module for Tasks {
    fn id(&self) -> &'static str {
        "tasks"
    }
    fn label(&self) -> &'static str {
        "Tasks"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_tasks.sql", 2 => "0002_no_link_label.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "tasks.read", label: "See the tasks of the workspace", default_roles: &Role::ALL },
            Permission { code: "tasks.write", label: "Add, assign and close tasks", default_roles: &Role::ALL },
            Permission { code: "tasks.delete", label: "Delete any task", default_roles: &[Role::Owner, Role::Admin] },
        ]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(Router::new().route("/", get(list).post(create)).route("/summary", get(summary)).route("/{id}", get(get_one).put(update).delete(remove)))
    }
    fn record_kinds(&self) -> Vec<RecordKind> {
        vec![RecordKind {
            kind: "tasks.task",
            label: "Task",
            plural: "Tasks",
            route: "/app/tasks/{id}",
            permission: "tasks.read",
            // the subtitle: the assignee
            titles_sql: "SELECT t.id, t.title, COALESCE(u.name, '') AS subtitle FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.workspace_id = $1 AND t.id = ANY($2)",
            search_sql: "SELECT t.id, t.title, COALESCE(u.name, '') AS subtitle FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
                          WHERE t.workspace_id = $1 AND t.title ILIKE $2 ORDER BY (t.status = 'done'), t.created_at DESC LIMIT $3",
        }]
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "tasks", label: "Tasks", table: "tasks" })]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        let rows = [
            ("Order shelf labels for the new range", "todo", "high", Some(-2)),
            ("Call the supplier about the late delivery", "todo", "high", Some(0)),
            ("Check the stock of the storage room", "doing", "normal", Some(1)),
            ("Prepare the price list for wholesale buyers", "doing", "normal", Some(3)),
            ("Plan the shifts for next week", "todo", "normal", Some(5)),
            ("Clean up the customer list", "todo", "low", None),
            ("Renew the cash register contract", "todo", "normal", Some(14)),
            ("Send the monthly report to the accountant", "done", "normal", Some(-5)),
        ];
        for (title, status, priority, due) in rows {
            insert_task(&mut *tx, &SeedTask { workspace_id: demo.workspace_id, title, status, priority, assignee_id: Some(demo.owner_id), due_in_days: due, link: None, created_by: Some(demo.owner_id) }).await?;
        }
        Ok(())
    }
    fn subscribes(&self) -> &'static [&'static str] {
        &["agency.project.created", "agency.stage.started", "deals.created"]
    }
    async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> {
        let (Some(ws), Some(id), Some(name)) = (
            e.workspace_id,
            e.payload.get("id").and_then(Value::as_str).and_then(|v| v.parse::<Uuid>().ok()),
            e.payload.get("name").and_then(Value::as_str),
        ) else {
            return Ok(());
        };
        let (title, link_kind, due) = match e.kind.as_str() {
            "agency.project.created" => (format!("Kick-off meeting: {name}"), "agency.project", 3),
            "agency.stage.started" => (name.to_owned(), "agency.stage", 7),
            "deals.created" => (format!("Call back: {name}"), "deals.deal", 1),
            _ => return Ok(()),
        };
        // a stage brings its own due date
        let due_on = e.payload.get("due_on").and_then(Value::as_str).and_then(|v| v.parse::<NaiveDate>().ok()).unwrap_or_else(|| add_days(today(), due));
        // the person the event names (the project's manager, the stage's or the deal's owner), else whoever did it
        let assignee = ["manager_id", "owner_id"].iter().find_map(|k| e.payload.get(*k).and_then(Value::as_str).and_then(|v| v.parse::<Uuid>().ok())).or(e.actor_id);
        sqlx::query(
            "INSERT INTO tasks (workspace_id, title, priority, assignee_id, due_on, link_kind, link_id, source, created_by)
             VALUES ($1, $2, 'high', $3, $4, $5, $6, 'event', $7)",
        )
        .bind(ws)
        .bind(title)
        .bind(assignee)
        .bind(due_on)
        .bind(link_kind)
        .bind(id)
        .bind(e.actor_id)
        .execute(&state.db)
        .await?;
        Ok(())
    }
}

fn today() -> NaiveDate {
    Utc::now().date_naive()
}

fn add_days(d: NaiveDate, n: i64) -> NaiveDate {
    if n >= 0 { d.checked_add_days(Days::new(n.unsigned_abs())) } else { d.checked_sub_days(Days::new(n.unsigned_abs())) }.unwrap_or(d)
}

/// A task for a seed (the demo workspace, or the lab's example workspaces that link tasks to records of other modules).
pub struct SeedTask<'a> {
    pub workspace_id: Uuid,
    pub title: &'a str,
    /// `todo`, `doing` or `done`
    pub status: &'a str,
    /// `low`, `normal` or `high`
    pub priority: &'a str,
    pub assignee_id: Option<Uuid>,
    /// the due date in days from today (negative: in the past)
    pub due_in_days: Option<i64>,
    /// `(kind, id)`: `("agency.project", id)`
    pub link: Option<(&'a str, Uuid)>,
    pub created_by: Option<Uuid>,
}

/// Inserts a task of a seed directly (no events).
pub async fn insert_task(tx: &mut sqlx::PgConnection, t: &SeedTask<'_>) -> ApiResult<Uuid> {
    let (kind, link_id) = t.link.map_or(("", None), |(k, i)| (k, Some(i)));
    Ok(sqlx::query_scalar(
        "INSERT INTO tasks (workspace_id, title, status, priority, assignee_id, due_on, link_kind, link_id, created_by, done_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $3 = 'done' THEN now() END) RETURNING id",
    )
    .bind(t.workspace_id)
    .bind(t.title)
    .bind(t.status)
    .bind(t.priority)
    .bind(t.assignee_id)
    .bind(t.due_in_days.map(|d| add_days(today(), d)))
    .bind(kind)
    .bind(link_id)
    .bind(t.created_by)
    .fetch_one(&mut *tx)
    .await?)
}

#[derive(Serialize, sqlx::FromRow)]
struct Task {
    id: Uuid,
    title: String,
    description: String,
    status: String,
    priority: String,
    assignee_id: Option<Uuid>,
    assignee: Option<String>,
    due_on: Option<NaiveDate>,
    overdue: bool,
    link_kind: String,
    link_id: Option<Uuid>,
    source: String,
    created_by: Option<Uuid>,
    author: Option<String>,
    created_at: DateTime<Utc>,
    done_at: Option<DateTime<Utc>>,
}

const SELECT: &str = "SELECT t.id, t.title, t.description, t.status, t.priority, t.assignee_id, a.name AS assignee, t.due_on,
       COALESCE(t.status <> 'done' AND t.due_on < CURRENT_DATE, false) AS overdue, t.link_kind, t.link_id, t.source, t.created_by, c.name AS author, t.created_at, t.done_at
  FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users c ON c.id = t.created_by";

/// The order of every list: open before done, overdue first, then by due date (none last), high priority first, the newest first.
const ORDER: &str = "ORDER BY (t.status = 'done'), (t.status <> 'done' AND t.due_on < CURRENT_DATE) DESC, t.due_on NULLS LAST,
  CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at DESC";

#[derive(Deserialize, Default)]
struct Filter {
    /// `me`, `none` or a user id
    assignee: Option<String>,
    /// `open` (to do and in progress), `todo`, `doing` or `done`
    status: Option<String>,
    link_kind: Option<String>,
    link_id: Option<Uuid>,
    overdue: Option<bool>,
    q: Option<String>,
}

/// The tasks of the workspace that match the filter, at most 500.
async fn list(State(state): State<AppState>, s: Scope, Query(f): Query<Filter>) -> ApiResult<Json<Vec<Task>>> {
    s.require("tasks.read")?;
    let assignee: Option<Uuid> = match f.assignee.as_deref() {
        Some("me") => Some(s.viewer.id),
        Some("none") | None | Some("") => None,
        Some(v) => Some(v.parse().map_err(|_| ApiError::bad_request("Unknown assignee"))?),
    };
    let status = f.status.filter(|v| !v.is_empty());
    if let Some(v) = status.as_deref()
        && v != "open"
        && !STATUSES.contains(&v)
    {
        return Err(ApiError::bad_request("Unknown status"));
    }
    let q = f.q.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty()).map(|v| format!("%{}%", v.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        "{SELECT} WHERE t.workspace_id = $1
           AND ($2::uuid IS NULL OR t.assignee_id = $2) AND (NOT $3 OR t.assignee_id IS NULL)
           AND ($4::text IS NULL OR ($4 = 'open' AND t.status <> 'done') OR t.status = $4)
           AND ($5::text IS NULL OR t.link_kind = $5) AND ($6::uuid IS NULL OR t.link_id = $6)
           AND (NOT $7 OR (t.status <> 'done' AND t.due_on < CURRENT_DATE))
           AND ($8::text IS NULL OR t.title ILIKE $8 OR t.description ILIKE $8)
         {ORDER} LIMIT 500"
    );
    Ok(Json(
        sqlx::query_as(&sql)
            .bind(s.workspace_id)
            .bind(assignee)
            .bind(f.assignee.as_deref() == Some("none"))
            .bind(status)
            .bind(f.link_kind.filter(|v| !v.is_empty()))
            .bind(f.link_id)
            .bind(f.overdue.unwrap_or(false))
            .bind(q)
            .fetch_all(&state.db)
            .await?,
    ))
}

/// The counters of the tasks page and the dashboard: the viewer's open, overdue and due today; the workspace's open, overdue and done in the last 7 days.
async fn summary(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Value>> {
    s.require("tasks.read")?;
    let row: (i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE status <> 'done' AND assignee_id = $2),
                count(*) FILTER (WHERE status <> 'done' AND assignee_id = $2 AND due_on < CURRENT_DATE),
                count(*) FILTER (WHERE status <> 'done' AND assignee_id = $2 AND due_on = CURRENT_DATE),
                count(*) FILTER (WHERE status <> 'done'),
                count(*) FILTER (WHERE status <> 'done' AND due_on < CURRENT_DATE),
                count(*) FILTER (WHERE status = 'done' AND done_at > now() - interval '7 days')
           FROM tasks WHERE workspace_id = $1",
    )
    .bind(s.workspace_id)
    .bind(s.viewer.id)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(json!({ "mine_open": row.0, "mine_overdue": row.1, "mine_today": row.2, "open": row.3, "overdue": row.4, "done_week": row.5 })))
}

async fn fetch(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Task> {
    sqlx::query_as(&format!("{SELECT} WHERE t.id = $1 AND t.workspace_id = $2")).bind(id).bind(workspace_id).fetch_optional(db).await?.ok_or_else(|| ApiError::not_found("Task"))
}

async fn get_one(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Task>> {
    s.require("tasks.read")?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

async fn ensure_member(db: &sqlx::PgPool, workspace_id: Uuid, user: Option<Uuid>) -> ApiResult<()> {
    let Some(user) = user else { return Ok(()) };
    let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2)")
        .bind(workspace_id)
        .bind(user)
        .fetch_one(db)
        .await?;
    if ok { Ok(()) } else { Err(ApiError::bad_request("The person is not a member of this workspace")) }
}

fn check_title(v: &str) -> ApiResult<String> {
    let v = v.trim();
    if v.is_empty() || v.chars().count() > 300 {
        return Err(ApiError::bad_request("A task title is 1 to 300 characters"));
    }
    Ok(v.to_owned())
}

fn check_description(v: &str) -> ApiResult<String> {
    if v.chars().count() > 5000 {
        return Err(ApiError::bad_request("A description is at most 5000 characters"));
    }
    Ok(v.trim().to_owned())
}

fn check_one(v: &str, allowed: &[&str], what: &str) -> ApiResult<()> {
    if allowed.contains(&v) { Ok(()) } else { Err(ApiError::bad_request(format!("Unknown {what}"))) }
}

#[derive(Deserialize)]
struct NewTask {
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    priority: Option<String>,
    #[serde(default)]
    assignee_id: Option<Uuid>,
    #[serde(default)]
    due_on: Option<NaiveDate>,
    #[serde(default)]
    link_kind: String,
    #[serde(default)]
    link_id: Option<Uuid>,
}

async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<NewTask>) -> ApiResult<Response> {
    s.require("tasks.write")?;
    let title = check_title(&b.title)?;
    let description = check_description(&b.description)?;
    let priority = b.priority.unwrap_or_else(|| "normal".to_owned());
    check_one(&priority, &PRIORITIES, "priority")?;
    ensure_member(&state.db, s.workspace_id, b.assignee_id).await?;
    let link_kind = b.link_kind.trim();
    let mut tx = state.db.begin().await?;
    check_link(&mut tx, &state.registry, s.workspace_id, link_kind, b.link_id).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO tasks (workspace_id, title, description, priority, assignee_id, due_on, link_kind, link_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(&title)
    .bind(description)
    .bind(&priority)
    .bind(b.assignee_id)
    .bind(b.due_on)
    .bind(link_kind)
    .bind(b.link_id)
    .bind(s.viewer.id)
    .fetch_one(&mut *tx)
    .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "tasks.created", json!({ "id": id, "title": title, "assignee_id": b.assignee_id })).await?;
    if let Some(a) = b.assignee_id.filter(|a| *a != s.viewer.id) {
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "tasks.assigned", json!({ "id": id, "title": title, "assignee_id": a })).await?;
    }
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(fetch(&state.db, s.workspace_id, id).await?)).into_response())
}

/// A field that may be left out (keep it), `null` (clear it) or a value.
#[allow(clippy::option_option)]
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[allow(clippy::option_option)]
struct TaskInput {
    title: Option<String>,
    description: Option<String>,
    status: Option<String>,
    priority: Option<String>,
    #[serde(default, deserialize_with = "present")]
    assignee_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    due_on: Option<Option<NaiveDate>>,
    /// given: the new link (`""` and no `link_id`: none); left out: kept
    link_kind: Option<String>,
    #[serde(default)]
    link_id: Option<Uuid>,
}

/// Changes the fields that are given. Done sets `done_at`, reopening clears it.
async fn update(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<TaskInput>) -> ApiResult<Json<Task>> {
    s.require("tasks.write")?;
    let old = fetch(&state.db, s.workspace_id, id).await?;
    let title = b.title.as_deref().map(check_title).transpose()?.unwrap_or(old.title);
    let description = b.description.as_deref().map(check_description).transpose()?.unwrap_or(old.description);
    let status = b.status.unwrap_or_else(|| old.status.clone());
    check_one(&status, &STATUSES, "status")?;
    let priority = b.priority.unwrap_or(old.priority);
    check_one(&priority, &PRIORITIES, "priority")?;
    let assignee = b.assignee_id.unwrap_or(old.assignee_id);
    ensure_member(&state.db, s.workspace_id, assignee).await?;
    let due_on = b.due_on.unwrap_or(old.due_on);
    let mut tx = state.db.begin().await?;
    let (link_kind, link_id) = match b.link_kind {
        Some(k) => {
            let k = k.trim().to_owned();
            check_link(&mut tx, &state.registry, s.workspace_id, &k, b.link_id).await?;
            (k, b.link_id)
        }
        None => (old.link_kind.clone(), old.link_id),
    };
    sqlx::query(
        "UPDATE tasks SET title = $3, description = $4, status = $5, priority = $6, assignee_id = $7, due_on = $8, link_kind = $9, link_id = $10, updated_at = now(),
                done_at = CASE WHEN $5 = 'done' THEN COALESCE(done_at, now()) END
          WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(s.workspace_id)
    .bind(&title)
    .bind(description)
    .bind(&status)
    .bind(priority)
    .bind(assignee)
    .bind(due_on)
    .bind(&link_kind)
    .bind(link_id)
    .execute(&mut *tx)
    .await?;
    if status == "done" && old.status != "done" {
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "tasks.done", json!({ "id": id, "title": title, "link_kind": link_kind, "link_id": link_id })).await?;
    }
    if let Some(a) = assignee.filter(|a| Some(*a) != old.assignee_id && *a != s.viewer.id) {
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "tasks.assigned", json!({ "id": id, "title": title, "assignee_id": a })).await?;
    }
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// The owner and the admins delete any task, everybody else only the tasks they made.
async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    let task = fetch(&state.db, s.workspace_id, id).await?;
    if task.created_by != Some(s.viewer.id) {
        s.require("tasks.delete")?;
    } else {
        s.require("tasks.write")?;
    }
    sqlx::query("DELETE FROM tasks WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
