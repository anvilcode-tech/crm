//! The system tasks: a queue in the table `admin_tasks`, a registry of handlers, runs in-process on tokio, a scheduler that starts the due tasks every second.
//!
//! A service adds its own work with [`register_handler`] (and, optionally, a curated card of the Run tab with [`register_action`]):
//!
//! ```ignore
//! loco_admin::tasks::register_handler("reports.build", HandlerDef::new("Build the daily report", |run| async move {
//!     run.total(2);
//!     run.step("Collecting", 500).await?;
//!     run.step("Saving", 500).await?;
//!     Ok(())
//! }).category("Data"));
//! ```
//!
//! The state of a run (steps, progress, status, error) is written to the row, so the admin reads it with plain REST (`GET /api/admin/tasks`).
//! Pause, resume and cancel act on the run through an in-memory control; a task found `in progress` at start (the process was restarted) is marked failed.
use crate::{
    cron::{first_run, next_after_run, validate_schedule, Schedule},
    error::{ApiError, ApiResult},
    store::{self, st, Ts},
};
use chrono::{DateTime, Utc};
use loco_rs::{
    app::AppContext,
    mailer::{Email, Mailer},
};
use sea_orm::{ConnectionTrait, DatabaseConnection, DbErr, FromQueryResult, Value};
use serde::Serialize;
use serde_json::{json, Value as Json};
use std::{
    collections::{BTreeMap, HashMap},
    future::Future,
    pin::Pin,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex, OnceLock, RwLock,
    },
    time::Duration,
};
use uuid::Uuid;

// --- handlers --------------------------------------------------------------------------------------------------------------------------------
/// Why a handler stopped: it was cancelled (nothing to report) or it failed (the message goes to the `error` of the task).
#[derive(Debug)]
pub enum HandlerError {
    Cancelled,
    Failed(String),
}
impl From<String> for HandlerError {
    fn from(s: String) -> Self {
        Self::Failed(s)
    }
}
impl From<&str> for HandlerError {
    fn from(s: &str) -> Self {
        Self::Failed(s.to_string())
    }
}
impl From<DbErr> for HandlerError {
    fn from(e: DbErr) -> Self {
        Self::Failed(e.to_string())
    }
}
impl From<loco_rs::Error> for HandlerError {
    fn from(e: loco_rs::Error) -> Self {
        Self::Failed(e.to_string())
    }
}

pub type HandlerResult = Result<(), HandlerError>;
type HandlerFn = Arc<dyn Fn(RunCtx) -> Pin<Box<dyn Future<Output = HandlerResult> + Send>> + Send + Sync>;

/// A handler of tasks: what a task of that `handler` name does when it runs.
#[derive(Clone)]
pub struct HandlerDef {
    pub description: String,
    /// The group the task is listed under (Maintenance, Mail, Data, Deploy, Demo, ...); the default is `Other`.
    pub category: String,
    /// Why tasks of this handler cannot run here (`None`: they can). A disabled handler is still listed (the Tasks page greys it out with the reason), but no run starts:
    /// not a Run card, not a task of its own, not a schedule. See [`HandlerDef::disabled`] and [`HandlerDef::only_in`].
    pub disabled: Option<String>,
    run: HandlerFn,
}

impl HandlerDef {
    pub fn new<F, Fut>(description: &str, f: F) -> Self
    where
        F: Fn(RunCtx) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = HandlerResult> + Send + 'static,
    {
        Self { description: description.to_string(), category: "Other".into(), disabled: None, run: Arc::new(move |c| Box::pin(f(c))) }
    }
    pub fn category(mut self, category: &str) -> Self {
        self.category = category.to_string();
        self
    }
    /// Disables the handler with a reason the Tasks page shows (for example "Not available in production").
    pub fn disabled(mut self, reason: &str) -> Self {
        self.disabled = Some(reason.to_string());
        self
    }
    /// Enables the handler only in the given deployments: the value of `DEPLOYMENT_ENV` (`local`, `stage`, `prod`, the compose convention; `LOCO_ENV` is `production` on
    /// staging too, so it cannot tell them apart). Anywhere else, or without the variable, it is disabled with "Not available in <deployment>".
    pub fn only_in(self, deployments: &[&str]) -> Self {
        let here = std::env::var("DEPLOYMENT_ENV").unwrap_or_default();
        if deployments.contains(&here.as_str()) {
            return self;
        }
        let name = match here.as_str() {
            "prod" => "production".to_string(),
            "stage" => "staging".to_string(),
            "" => "this deployment (DEPLOYMENT_ENV is not set)".to_string(),
            other => other.to_string(),
        };
        self.disabled(&format!("Not available in {name}"))
    }
}

/// A curated card of the Run tab: runs the handler of the same `name` on one task row (made at its first run, without a schedule).
#[derive(Clone, Debug, Serialize)]
pub struct ActionSpec {
    pub name: String,
    pub title: String,
    pub category: Option<String>,
    pub description: String,
    pub confirm: String,
    pub dangerous: bool,
    pub payload: Json,
}

#[derive(Default)]
struct Control {
    cancelled: AtomicBool,
    paused: AtomicBool,
}

struct Engine {
    handlers: RwLock<BTreeMap<String, HandlerDef>>,
    actions: RwLock<Vec<ActionSpec>>,
    running: Mutex<HashMap<Uuid, Arc<Control>>>,
    scheduler: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

fn engine() -> &'static Engine {
    static E: OnceLock<Engine> = OnceLock::new();
    E.get_or_init(|| {
        let e = Engine { handlers: RwLock::new(BTreeMap::new()), actions: RwLock::new(Vec::new()), running: Mutex::new(HashMap::new()), scheduler: Mutex::new(None) };
        register_builtin(&e);
        e
    })
}

/// Adds (or replaces) a handler of the system tasks. Call it at the start of the app (the `before_run` of an initializer, or `Hooks::routes`).
pub fn register_handler(name: &str, def: HandlerDef) {
    engine().handlers.write().expect("handlers").insert(name.to_string(), def);
}

/// Adds a curated action (a card of the Run tab); its handler is registered with [`register_handler`] under the same `name`.
pub fn register_action(spec: ActionSpec) {
    let mut actions = engine().actions.write().expect("actions");
    actions.retain(|a| a.name != spec.name);
    actions.push(spec);
}

fn handler(name: &str) -> Option<HandlerDef> {
    engine().handlers.read().expect("handlers").get(name).cloned()
}

/// 403 when the handler is disabled here (see [`HandlerDef::disabled`]).
fn enabled(handler_name: &str) -> ApiResult<()> {
    match handler(handler_name).and_then(|h| h.disabled) {
        Some(reason) => Err(ApiError::new(403, format!("forbidden: `{handler_name}` is disabled: {reason}"))),
        None => Ok(()),
    }
}

// --- a run -----------------------------------------------------------------------------------------------------------------------------------
#[derive(Clone, Serialize)]
struct Step {
    name: String,
    done: bool,
}

/// What a handler gets: the app, the payload of the task, and the reporting of the steps.
#[derive(Clone)]
pub struct RunCtx {
    pub ctx: AppContext,
    pub task_id: Uuid,
    pub payload: Json,
    ctl: Arc<Control>,
    total: Arc<AtomicUsize>,
    steps: Arc<Mutex<Vec<Step>>>,
}

impl RunCtx {
    /// How many steps the run has (the progress is the share of the finished ones).
    pub fn total(&self, n: usize) {
        self.total.store(n.max(1), Ordering::Relaxed);
    }

    /// Reports a step: it is shown while it runs and takes `ms` of running time (a pause stops the clock). A step of half a second or more moves the progress smoothly.
    pub async fn step(&self, name: &str, ms: u64) -> HandlerResult {
        self.step_with(name, ms, ms >= 500).await
    }

    /// Like [`step`](Self::step), with `smooth` chosen: false keeps the progress still and jumps when the step ends.
    pub async fn step_with(&self, name: &str, ms: u64, smooth: bool) -> HandlerResult {
        let alive = || if self.ctl.cancelled.load(Ordering::Relaxed) { Err(HandlerError::Cancelled) } else { Ok(()) };
        alive()?;
        let total = self.total.load(Ordering::Relaxed) as f64;
        let (done, snapshot) = {
            let mut steps = self.steps.lock().expect("steps");
            let done = steps.iter().filter(|s| s.done).count() as f64;
            for s in steps.iter_mut() {
                s.done = true;
            }
            steps.push(Step { name: name.to_string(), done: false });
            (done, steps.clone())
        };
        self.save(&snapshot, (done / total).min(0.99)).await;
        let mut active = 0u64;
        while active < ms {
            let slice = (ms - active).min(250);
            tokio::time::sleep(Duration::from_millis(slice)).await;
            alive()?;
            if self.ctl.paused.load(Ordering::Relaxed) {
                while self.ctl.paused.load(Ordering::Relaxed) && !self.ctl.cancelled.load(Ordering::Relaxed) {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
                alive()?;
                continue;
            }
            active += slice;
            if smooth {
                self.save(&snapshot, ((done + (active as f64 / ms as f64).min(1.0)) / total).min(0.99)).await;
            }
        }
        alive()?;
        let snapshot = {
            let mut steps = self.steps.lock().expect("steps");
            for s in steps.iter_mut() {
                s.done = true;
            }
            steps.clone()
        };
        self.save(&snapshot, ((done + 1.0) / total).min(1.0)).await;
        Ok(())
    }

    async fn save(&self, steps: &[Step], progress: f64) {
        let sql = "UPDATE admin_tasks SET steps = $2, progress = $3, updated_at = now() WHERE id = $1 AND status IN ('in progress', 'paused')";
        let _ = self.ctx.db.execute_raw(st(sql, vec![self.task_id.into(), json!(steps).into(), progress.into()])).await;
    }
}

// --- rows ------------------------------------------------------------------------------------------------------------------------------------
#[derive(Debug, Clone, FromQueryResult)]
pub struct TaskRow {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub handler: String,
    pub payload: Json,
    pub steps: Json,
    pub progress: f64,
    pub status: String,
    pub schedule: Option<Json>,
    pub next_run_at: Option<Ts>,
    pub started_at: Option<Ts>,
    pub completed_at: Option<Ts>,
    pub error: Option<String>,
    pub runs: i32,
    pub updated_at: Ts,
    pub created_at: Ts,
}

const COLS: &str = "id, name, description, handler, payload, steps, progress, status, schedule, next_run_at, started_at, completed_at, error, runs, updated_at, created_at";

impl TaskRow {
    /// The JSON of the admin API (the names of `system_tasks::Task`).
    pub fn json(&self) -> Json {
        let t = |v: &Option<Ts>| v.map_or(Json::Null, |t| Json::String(store::iso(t)));
        json!({
            "id": self.id.to_string(), "name": self.name, "description": self.description, "handler": self.handler, "payload": self.payload, "steps": self.steps,
            "progress": self.progress, "status": self.status, "schedule": self.schedule.clone().unwrap_or(Json::Null), "next_run_at": t(&self.next_run_at),
            "started_at": t(&self.started_at), "completed_at": t(&self.completed_at), "error": self.error, "runs": self.runs,
            "updated_at": store::iso(self.updated_at), "created_at": store::iso(self.created_at),
        })
    }
    fn schedule(&self) -> Option<Schedule> {
        self.schedule.clone().and_then(|v| serde_json::from_value(v).ok())
    }
    fn running(&self) -> bool {
        self.status == "in progress" || self.status == "paused"
    }
}

pub async fn list(db: &DatabaseConnection) -> Result<Vec<TaskRow>, DbErr> {
    TaskRow::find_by_statement(st(&format!("SELECT {COLS} FROM admin_tasks ORDER BY created_at DESC, id"), vec![])).all(db).await
}

pub async fn get(db: &DatabaseConnection, id: &str) -> Result<Option<TaskRow>, DbErr> {
    let Ok(id) = Uuid::parse_str(id) else { return Ok(None) };
    TaskRow::find_by_statement(st(&format!("SELECT {COLS} FROM admin_tasks WHERE id = $1"), vec![id.into()])).one(db).await
}

async fn need(db: &DatabaseConnection, id: &str) -> ApiResult<TaskRow> {
    get(db, id).await?.ok_or_else(|| ApiError::not_found("task", id))
}

fn schedule_json(s: &Option<Schedule>) -> Value {
    s.as_ref().map_or(Option::<Json>::None.into(), |s| serde_json::to_value(s).ok().into())
}

fn ts(t: Option<DateTime<Utc>>) -> Value {
    t.into()
}

fn check_fields(name: &str, handler_name: &str) -> ApiResult<String> {
    let n = name.trim();
    if n.is_empty() || n.chars().count() > 120 {
        return Err(ApiError::bad("name must be 1–120 characters"));
    }
    if handler(handler_name).is_none() {
        return Err(ApiError::bad(format!("unknown handler `{handler_name}`")));
    }
    enabled(handler_name)?;
    Ok(n.to_string())
}

fn parse_schedule(v: &Json) -> ApiResult<Option<Schedule>> {
    if v.is_null() {
        return Ok(None);
    }
    let s: Schedule = serde_json::from_value(v.clone()).map_err(|_| ApiError::bad("bad schedule: expected { type: interval | cron | delay, value }"))?;
    validate_schedule(&Some(s.clone())).map_err(ApiError::bad)?;
    Ok(Some(s))
}

fn field<'a>(b: &'a Json, k: &str) -> Option<&'a Json> {
    b.get(k)
}

async fn insert(db: &DatabaseConnection, name: String, description: String, handler: &str, payload: Json, schedule: Option<Schedule>, next: Option<DateTime<Utc>>) -> Result<TaskRow, DbErr> {
    let sql = format!("INSERT INTO admin_tasks (id, name, description, handler, payload, schedule, next_run_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING {COLS}");
    let vals = vec![Uuid::new_v4().into(), name.into(), description.into(), handler.into(), payload.into(), schedule_json(&schedule), ts(next)];
    TaskRow::find_by_statement(st(&sql, vals)).one(db).await?.ok_or_else(|| DbErr::Custom("no row".into()))
}

/// `POST /tasks`: a task with no schedule runs once, at once.
pub async fn create(db: &DatabaseConnection, b: &Json) -> ApiResult<TaskRow> {
    let name = check_fields(field(b, "name").and_then(Json::as_str).unwrap_or(""), field(b, "handler").and_then(Json::as_str).unwrap_or(""))?;
    let schedule = parse_schedule(field(b, "schedule").unwrap_or(&Json::Null))?;
    let next = first_run(&schedule, Utc::now()).map_err(ApiError::bad)?;
    let payload = field(b, "payload").filter(|p| !p.is_null()).cloned().unwrap_or_else(|| json!({}));
    let description = field(b, "description").and_then(Json::as_str).unwrap_or("").trim().to_string();
    Ok(insert(db, name, description, field(b, "handler").and_then(Json::as_str).unwrap_or(""), payload, schedule, Some(next)).await?)
}

/// `PUT /tasks/:id`
pub async fn update(db: &DatabaseConnection, id: &str, b: &Json) -> ApiResult<TaskRow> {
    let t = need(db, id).await?;
    if t.running() && (field(b, "handler").is_some() || field(b, "payload").is_some() || field(b, "schedule").is_some()) {
        return Err(ApiError::new(409, "conflict: cancel the running task before changing handler, payload or schedule"));
    }
    let mut sets: Vec<(&str, Value)> = Vec::new();
    let new_handler = field(b, "handler").and_then(Json::as_str);
    if field(b, "name").is_some() || new_handler.is_some() {
        let name = check_fields(field(b, "name").and_then(Json::as_str).unwrap_or(&t.name), new_handler.unwrap_or(&t.handler))?;
        sets.push(("name", name.into()));
        sets.push(("handler", new_handler.unwrap_or(&t.handler).into()));
    }
    if let Some(d) = field(b, "description").and_then(Json::as_str) {
        sets.push(("description", d.trim().into()));
    }
    if let Some(p) = field(b, "payload") {
        sets.push(("payload", if p.is_null() { json!({}) } else { p.clone() }.into()));
    }
    if let Some(sv) = field(b, "schedule") {
        let schedule = parse_schedule(sv)?;
        sets.push(("schedule", schedule_json(&schedule)));
        // no schedule = manual only
        let next = match &schedule {
            Some(_) => Some(first_run(&schedule, Utc::now()).map_err(ApiError::bad)?),
            None => None,
        };
        sets.push(("next_run_at", ts(next)));
        if t.status == "cancelled" && schedule.is_some() {
            sets.push(("status", "pending".into()));
        }
    }
    sets.push(("updated_at", Utc::now().into()));
    let mut vals: Vec<Value> = vec![t.id.into()];
    let assign: Vec<String> = sets
        .into_iter()
        .map(|(c, v)| {
            vals.push(v);
            format!("{c} = ${}", vals.len())
        })
        .collect();
    let sql = format!("UPDATE admin_tasks SET {} WHERE id = $1 RETURNING {COLS}", assign.join(", "));
    TaskRow::find_by_statement(st(&sql, vals)).one(db).await?.ok_or_else(|| ApiError::not_found("task", id))
}

/// `DELETE /tasks/:id` (a running one is stopped first)
pub async fn delete(db: &DatabaseConnection, id: &str) -> ApiResult<()> {
    let t = need(db, id).await?;
    if let Some(ctl) = engine().running.lock().expect("running").get(&t.id) {
        ctl.cancelled.store(true, Ordering::Relaxed);
    }
    db.execute_raw(st("DELETE FROM admin_tasks WHERE id = $1", vec![t.id.into()])).await?;
    Ok(())
}

// --- running ---------------------------------------------------------------------------------------------------------------------------------
/// Takes a task for a run (status `in progress`, one run more); `None` when somebody else has it. `due` also needs its `next_run_at` to have come.
async fn claim(db: &DatabaseConnection, id: Uuid, due: bool) -> Result<Option<TaskRow>, DbErr> {
    let extra = if due { " AND next_run_at IS NOT NULL AND next_run_at <= now() AND status <> 'cancelled'" } else { "" };
    let sql = format!(
        "UPDATE admin_tasks SET status = 'in progress', progress = 0, steps = '[]'::jsonb, error = NULL, started_at = now(), completed_at = NULL, runs = runs + 1, next_run_at = NULL, updated_at = now() WHERE id = $1 AND status NOT IN ('in progress', 'paused'){extra} RETURNING {COLS}"
    );
    TaskRow::find_by_statement(st(&sql, vec![id.into()])).one(db).await
}

async fn execute(ctx: AppContext, task: TaskRow) {
    let ctl = Arc::new(Control::default());
    engine().running.lock().expect("running").insert(task.id, ctl.clone());
    let started = task.started_at.map_or_else(Utc::now, |t| t.with_timezone(&Utc));
    let schedule = task.schedule();
    let steps = Arc::new(Mutex::new(Vec::new()));
    let outcome = match handler(&task.handler) {
        None => Err(HandlerError::Failed(format!("unknown handler `{}`", task.handler))),
        // the last guard: a scheduled task (or a row made before the handler was disabled) does not run either
        Some(def) if def.disabled.is_some() => Err(HandlerError::Failed(format!("disabled: {}", def.disabled.unwrap_or_default()))),
        Some(def) => {
            let run = RunCtx { ctx: ctx.clone(), task_id: task.id, payload: if task.payload.is_object() { task.payload.clone() } else { json!({}) }, ctl: ctl.clone(), total: Arc::new(AtomicUsize::new(1)), steps: steps.clone() };
            match tokio::spawn((def.run)(run)).await {
                Ok(r) => r,
                Err(e) => Err(HandlerError::Failed(format!("the handler panicked: {e}"))),
            }
        }
    };
    let finished = Utc::now();
    let next = next_after_run(&schedule, started, finished);
    let live = "status IN ('in progress', 'paused')"; // a cancelled or deleted task keeps what the cancel wrote
    let stmt = match outcome {
        Ok(()) => {
            let done: Vec<Step> = steps.lock().expect("steps").iter().map(|s| Step { name: s.name.clone(), done: true }).collect();
            Some(st(
                &format!("UPDATE admin_tasks SET status = 'completed', progress = 1, steps = $4, completed_at = $2, next_run_at = $3, updated_at = now() WHERE id = $1 AND {live}"),
                vec![task.id.into(), finished.into(), ts(next), json!(done).into()],
            ))
        }
        Err(HandlerError::Failed(msg)) => Some(st(
            &format!("UPDATE admin_tasks SET status = 'failed', error = $2, completed_at = $3, next_run_at = $4, updated_at = now() WHERE id = $1 AND {live}"),
            vec![task.id.into(), msg.into(), finished.into(), ts(next)],
        )),
        Err(HandlerError::Cancelled) => None,
    };
    if let Some(stmt) = stmt {
        if let Err(e) = ctx.db.execute_raw(stmt).await {
            tracing::warn!(error = %e, "admin tasks: could not write the result of a run");
        }
    }
    engine().running.lock().expect("running").remove(&task.id);
}

/// `POST /tasks/:id/run`: 409 while it runs.
pub async fn run(ctx: &AppContext, id: &str) -> ApiResult<TaskRow> {
    let t = need(&ctx.db, id).await?;
    enabled(&t.handler)?;
    let Some(claimed) = claim(&ctx.db, t.id, false).await? else {
        return Err(ApiError::new(409, "conflict: task is already running"));
    };
    tokio::spawn(execute(ctx.clone(), claimed.clone()));
    Ok(claimed)
}

/// `POST /tasks/:id/pause`: its clock stops where it is (409 when it does not run).
pub async fn pause(db: &DatabaseConnection, id: &str) -> ApiResult<TaskRow> {
    let t = need(db, id).await?;
    let ctl = engine().running.lock().expect("running").get(&t.id).cloned();
    let (true, Some(ctl)) = (t.status == "in progress", ctl) else {
        return Err(ApiError::new(409, format!("conflict: task is {}, nothing to pause", t.status)));
    };
    ctl.paused.store(true, Ordering::Relaxed);
    set_status(db, &t, "paused").await
}

/// `POST /tasks/:id/resume`
pub async fn resume(db: &DatabaseConnection, id: &str) -> ApiResult<TaskRow> {
    let t = need(db, id).await?;
    let ctl = engine().running.lock().expect("running").get(&t.id).cloned();
    let (true, Some(ctl)) = (t.status == "paused", ctl) else {
        return Err(ApiError::new(409, format!("conflict: task is {}, nothing to resume", t.status)));
    };
    ctl.paused.store(false, Ordering::Relaxed);
    set_status(db, &t, "in progress").await
}

async fn set_status(db: &DatabaseConnection, t: &TaskRow, status: &str) -> ApiResult<TaskRow> {
    let sql = format!("UPDATE admin_tasks SET status = $2, updated_at = now() WHERE id = $1 RETURNING {COLS}");
    TaskRow::find_by_statement(st(&sql, vec![t.id.into(), status.into()])).one(db).await?.ok_or_else(|| ApiError::not_found("task", &t.id.to_string()))
}

/// `POST /tasks/:id/cancel`: a running task is stopped, a pending one dropped from the queue; 409 for anything else.
pub async fn cancel(db: &DatabaseConnection, id: &str) -> ApiResult<TaskRow> {
    let t = need(db, id).await?;
    if t.running() {
        if let Some(ctl) = engine().running.lock().expect("running").get(&t.id) {
            ctl.cancelled.store(true, Ordering::Relaxed);
            ctl.paused.store(false, Ordering::Relaxed);
        }
    } else if t.status != "pending" {
        return Err(ApiError::new(409, format!("conflict: task is {}, nothing to cancel", t.status)));
    }
    let sql = format!("UPDATE admin_tasks SET status = 'cancelled', completed_at = now(), next_run_at = NULL, updated_at = now() WHERE id = $1 RETURNING {COLS}");
    TaskRow::find_by_statement(st(&sql, vec![t.id.into()])).one(db).await?.ok_or_else(|| ApiError::not_found("task", id))
}

// --- handlers list, actions ------------------------------------------------------------------------------------------------------------------
pub fn handlers_json() -> Vec<Json> {
    engine().handlers.read().expect("handlers").iter().map(|(n, h)| json!({ "name": n, "description": h.description, "category": h.category, "disabled": h.disabled })).collect()
}

async fn action_task(db: &DatabaseConnection, a: &ActionSpec) -> Result<Option<TaskRow>, DbErr> {
    TaskRow::find_by_statement(st(&format!("SELECT {COLS} FROM admin_tasks WHERE handler = $1 AND name = $2 ORDER BY created_at LIMIT 1"), vec![a.name.clone().into(), a.title.clone().into()])).one(db).await
}

/// The curated actions with the state of their task row (`GET /tasks/actions`).
pub async fn actions_json(db: &DatabaseConnection) -> Result<Vec<Json>, DbErr> {
    let specs = engine().actions.read().expect("actions").clone();
    let mut out = Vec::new();
    for a in specs {
        let t = action_task(db, &a).await?;
        let def = handler(&a.name);
        let category = a.category.clone().or_else(|| def.as_ref().map(|h| h.category.clone())).unwrap_or_else(|| "Other".into());
        let disabled = def.and_then(|h| h.disabled);
        let tj = |f: fn(&TaskRow) -> Option<Ts>| t.as_ref().and_then(f).map_or(Json::Null, |x| Json::String(store::iso(x)));
        out.push(json!({
            "name": a.name, "title": a.title, "category": category, "description": a.description, "confirm": a.confirm, "dangerous": a.dangerous, "payload": a.payload, "disabled": disabled,
            "task_id": t.as_ref().map(|t| t.id.to_string()), "status": t.as_ref().map(|t| t.status.clone()), "runs": t.as_ref().map_or(0, |t| t.runs),
            "started_at": tj(|t| t.started_at), "completed_at": tj(|t| t.completed_at), "error": t.as_ref().and_then(|t| t.error.clone()),
        }));
    }
    Ok(out)
}

/// The one task row of an action, made when it is first needed (a run or its edit page), without a schedule: 404 for an unknown action.
pub async fn open_action(db: &DatabaseConnection, name: &str) -> ApiResult<TaskRow> {
    let a = engine().actions.read().expect("actions").iter().find(|a| a.name == name).cloned().ok_or_else(|| ApiError::not_found("action", name))?;
    if let Some(t) = action_task(db, &a).await? {
        return Ok(t);
    }
    Ok(insert(db, a.title.clone(), a.description.clone(), &a.name, a.payload.clone(), None, None).await?)
}

/// Runs an action on its task row: 404 for an unknown action, 409 while it runs.
pub async fn run_action(ctx: &AppContext, name: &str) -> ApiResult<TaskRow> {
    enabled(name)?;
    let t = open_action(&ctx.db, name).await?;
    if t.running() {
        return Err(ApiError::new(409, format!("conflict: action `{name}` is running")));
    }
    run(ctx, &t.id.to_string()).await
}

// --- the scheduler ---------------------------------------------------------------------------------------------------------------------------
/// Starts the scheduler (once per process): tasks left `in progress` by a previous process are marked failed, then every second the tasks whose time has come are started.
pub fn start_scheduler(ctx: AppContext) {
    let mut slot = engine().scheduler.lock().expect("scheduler");
    if slot.as_ref().is_some_and(|h| !h.is_finished()) {
        return; // it runs (a finished one is a runtime that ended: tests boot the app many times)
    }
    *slot = Some(tokio::spawn(async move {
        if let Err(e) = fail_interrupted(&ctx.db).await {
            tracing::warn!(error = %e, "admin tasks: could not check the interrupted tasks");
        }
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            if let Err(e) = tick(&ctx).await {
                tracing::warn!(error = %e, "admin tasks: scheduler tick failed");
            }
        }
    }));
}

async fn fail_interrupted(db: &DatabaseConnection) -> Result<(), DbErr> {
    let rows = TaskRow::find_by_statement(st(&format!("SELECT {COLS} FROM admin_tasks WHERE status IN ('in progress', 'paused')"), vec![])).all(db).await?;
    for t in rows {
        if engine().running.lock().expect("running").contains_key(&t.id) {
            continue; // a run of this very process
        }
        let started = t.started_at.map_or_else(Utc::now, |x| x.with_timezone(&Utc));
        let next = next_after_run(&t.schedule(), started, Utc::now());
        db.execute_raw(st("UPDATE admin_tasks SET status = 'failed', error = 'interrupted: the server was restarted', completed_at = now(), next_run_at = $2, updated_at = now() WHERE id = $1", vec![t.id.into(), ts(next)])).await?;
    }
    Ok(())
}

async fn tick(ctx: &AppContext) -> Result<(), DbErr> {
    #[derive(FromQueryResult)]
    struct Id {
        id: Uuid,
    }
    let due = Id::find_by_statement(st("SELECT id FROM admin_tasks WHERE next_run_at IS NOT NULL AND next_run_at <= now() AND status NOT IN ('in progress', 'paused', 'cancelled')", vec![])).all(&ctx.db).await?;
    for Id { id } in due {
        if let Some(t) = claim(&ctx.db, id, true).await? {
            tokio::spawn(execute(ctx.clone(), t));
        }
    }
    Ok(())
}

// --- the built-in handlers -------------------------------------------------------------------------------------------------------------------
struct AdminMailer;
impl Mailer for AdminMailer {
    fn opts() -> loco_rs::mailer::MailerOpts {
        loco_rs::mailer::MailerOpts { from: crate::mail_from("Admin"), ..Default::default() }
    }
}

fn step_ms(c: &RunCtx, default: u64) -> u64 {
    c.payload.get("step_ms").and_then(Json::as_u64).unwrap_or(default)
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn register_builtin(e: &Engine) {
    let mut h = e.handlers.write().expect("handlers");
    h.insert(
        "sessions.cleanup".into(),
        HandlerDef::new("Remove the admin sessions that expired or were not used for a month", |c| async move {
            c.total(2);
            c.step("Looking for old sessions", 500).await?;
            let n = store::delete_expired_sessions(&c.ctx.db).await?;
            c.step(&format!("Removed {n} old sessions"), 500).await
        })
        .category("Maintenance"),
    );
    h.insert(
        "demo.progress".into(),
        HandlerDef::new("A demo task that reports its progress step by step", |c| async move {
            let steps = ["Preparing", "Fetching the data", "Processing", "Saving the result", "Finishing"];
            c.total(steps.len());
            let ms = step_ms(&c, 900);
            for s in steps {
                c.step(s, ms).await?;
            }
            Ok(())
        })
        .category("Demo"),
    );
    h.insert(
        "demo.fail".into(),
        HandlerDef::new("A demo task that always fails", |c| async move {
            c.total(3);
            let ms = step_ms(&c, 600);
            c.step("Starting", ms).await?;
            c.step("Calling the service", ms).await?;
            Err("demo failure: the service did not answer".into())
        })
        .category("Demo"),
    );
    h.insert(
        "deploy.config".into(),
        HandlerDef::new("A fake deployment of the configuration: ten steps, one every three seconds (half a minute in all)", |c| async move {
            let steps = [
                "Checking the configuration",
                "Building the release",
                "Uploading to node 1",
                "Uploading to node 2",
                "Uploading to node 3",
                "Restarting node 1",
                "Restarting node 2",
                "Restarting node 3",
                "Checking the health of the nodes",
                "Finishing the deployment",
            ];
            c.total(steps.len());
            let ms = step_ms(&c, 3000);
            for s in steps {
                c.step_with(s, ms, false).await?; // the progress jumps every step
            }
            Ok(())
        })
        .category("Deploy"),
    );
    h.insert(
        "email.send".into(),
        HandlerDef::new("Send an e-mail through the mailer of the app (payload: to, subject, body)", |c| async move {
            let get = |k: &str| c.payload.get(k).and_then(Json::as_str).map(str::to_string);
            let (Some(to), Some(subject), Some(body)) = (get("to"), get("subject"), get("body")) else {
                return Err("the payload needs `to` (an address), `subject` and `body`".into());
            };
            if !to.contains('@') {
                return Err("the payload needs `to` (an address), `subject` and `body`".into());
            }
            c.total(2);
            c.step("Preparing the letter", 300).await?;
            let email = Email { to: to.to_lowercase(), subject, text: body.clone(), html: format!("<p>{}</p>", html_escape(&body)), ..Default::default() };
            AdminMailer::deliver_now(&c.ctx, &email).await?;
            c.step(&format!("Sent to {to}"), 200).await
        })
        .category("Mail"),
    );
    drop(h);
    let mut a = e.actions.write().expect("actions");
    a.push(ActionSpec {
        name: "deploy.config".into(),
        title: "Deploy config".into(),
        category: Some("Deploy".into()),
        description: "A fake deployment of the configuration to three nodes: the progress changes every three seconds and the whole run takes half a minute.".into(),
        confirm: String::new(),
        dangerous: false,
        payload: json!({}),
    });
    a.push(ActionSpec {
        name: "email.send".into(),
        title: "Send a test letter".into(),
        category: Some("Mail".into()),
        description: "Sends a test letter to test@example.com through the mailer of the app (in the dev stack it lands in Mailpit).".into(),
        confirm: String::new(),
        dangerous: false,
        payload: json!({ "to": "test@example.com", "subject": "A test letter from the admin", "body": "This letter was sent by the system task `email.send`." }),
    });
}
