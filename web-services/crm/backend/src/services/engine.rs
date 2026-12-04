//! The worker of the automation: every few seconds it takes the new events (`crm_events`, written by a trigger of the database), runs the rules that answer them, puts messages
//! and webhook calls into `deliveries`, sends what is due there and reads the buttons pressed in Telegram. Several instances of the backend can run it at once: rows are taken with
//! `FOR UPDATE SKIP LOCKED`.
//!
//! An event is taken once: a crash in the middle of a rule loses that run, it never runs twice. A delivery is at least once: after a failure it is tried again (6 times in about 15 hours).
use std::time::Duration;

use loco_rs::app::AppContext;
use sea_orm::{ConnectionTrait, DatabaseConnection, TransactionTrait};
use serde_json::{json, Value};

use super::{
    automation::{parse, ActionKind, Field, Operator, Trigger},
    integrations, sql,
};
use crate::api::ApiResult;

const TICK: Duration = Duration::from_secs(5);
/// Minutes to wait after the 1st, 2nd, ... failure; after the last one the delivery is given up.
const RETRY_MINUTES: [i64; 5] = [1, 5, 30, 120, 720];

/// Starts the two loops of this process; `AUTOMATION=off` switches them off.
pub fn start(ctx: &AppContext) {
    if std::env::var("AUTOMATION").is_ok_and(|v| v.eq_ignore_ascii_case("off")) {
        tracing::info!("the automation worker is off (AUTOMATION=off)");
        return;
    }
    let rules = ctx.clone();
    tokio::spawn(async move {
        for round in 0_u64.. {
            if let Err(e) = tick(&rules).await {
                tracing::error!(error = %e.error, "automation: the tick failed");
            }
            if round % 720 == 0 {
                // once an hour
                if let Err(e) = forget_old(&rules.db).await {
                    tracing::error!(error = %e.error, "automation: the old log could not be deleted");
                }
            }
            tokio::time::sleep(TICK).await;
        }
    });
    // its own loop: a slow Telegram must not hold the rules
    let buttons = ctx.clone();
    tokio::spawn(async move {
        loop {
            if let Err(e) = integrations::read_buttons(&buttons.db).await {
                tracing::error!(error = %e.error, "telegram: the buttons could not be read");
            }
            tokio::time::sleep(TICK).await;
        }
    });
}

/// One round: the events, the idle leads, the deliveries.
pub async fn tick(ctx: &AppContext) -> ApiResult<()> {
    let db = &ctx.db;
    loop {
        let events = sql::rows(
            db,
            "UPDATE crm_events SET processed_at = now() WHERE id IN (SELECT id FROM crm_events WHERE processed_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
             RETURNING id, workspace_id, kind, lead_id, before, after, depth, created_at",
            vec![],
        )
        .await?;
        let mut events = events;
        events.sort_by_key(|e| sql::n(e, "id")); // RETURNING has no order
        if events.is_empty() {
            break;
        }
        for e in &events {
            if let Err(err) = on_event(db, e).await {
                tracing::error!(error = %err.error, event = sql::n(e, "id"), "automation: the event failed");
            }
        }
    }
    idle_leads(db).await?;
    deliver(ctx).await
}

/// The log of what was sent and of the form requests is kept for 90 days. The history of the leads and the runs of the rules stay.
async fn forget_old(db: &DatabaseConnection) -> ApiResult<()> {
    sql::run(db, "DELETE FROM deliveries WHERE state <> 'waiting' AND created_at < now() - interval '90 days'", vec![]).await?;
    sql::run(db, "DELETE FROM form_requests WHERE created_at < now() - interval '90 days'", vec![]).await?;
    Ok(())
}

/// Does the condition hold for this lead (a row of `leads` as JSON)?
#[must_use]
pub fn holds(field: &str, operator: &str, value: &str, lead: &Value) -> bool {
    let Some(op) = parse::<Operator>(operator) else { return false };
    match parse::<Field>(field) {
        Some(Field::Always) => true,
        Some(Field::LeadStatus) => match op {
            Operator::Equals => sql::s(lead, "status") == value,
            Operator::NotEquals => sql::s(lead, "status") != value,
            _ => false,
        },
        Some(Field::QualificationScore) => {
            let (Ok(want), score) = (value.parse::<i64>(), sql::n(lead, "qualification_score")) else { return false };
            match op {
                Operator::Equals => score == want,
                Operator::NotEquals => score != want,
                Operator::GreaterThan => score > want,
                Operator::LessThan => score < want,
            }
        }
        None => false,
    }
}

/// Does a rule with this trigger answer the event? "Lead changed" answers when its condition starts to hold, so a rule does not repeat itself on every later edit.
#[must_use]
pub fn answers(rule: &Value, event: &Value) -> bool {
    let now = holds(sql::s(rule, "cond_field"), sql::s(rule, "cond_operator"), sql::s(rule, "cond_value"), &event["after"]);
    let before = || event["before"].is_object() && holds(sql::s(rule, "cond_field"), sql::s(rule, "cond_operator"), sql::s(rule, "cond_value"), &event["before"]);
    match parse::<Trigger>(sql::s(rule, "trigger_kind")) {
        Some(Trigger::LeadCreated) => sql::s(event, "kind") == "lead.created" && now,
        Some(Trigger::StageChanged) => sql::s(event, "kind") == "lead.stage_changed" && now,
        Some(Trigger::LeadChanged) => now && (sql::s(rule, "cond_field") == "always" || !before()),
        Some(Trigger::LeadIdle) | None => false,
    }
}

async fn on_event(db: &DatabaseConnection, event: &Value) -> ApiResult<()> {
    let pid = sql::n(event, "workspace_id");
    integrations::queue_webhooks(db, event).await?;
    let rules = sql::rows(db, "SELECT * FROM automation_rules WHERE workspace_id = $1 AND enabled AND trigger_kind <> 'lead_idle' ORDER BY id", vec![pid.into()]).await?;
    for rule in rules.iter().filter(|r| answers(r, event)) {
        act(db, rule, sql::n(event, "lead_id"), sql::n(event, "depth")).await?;
    }
    Ok(())
}

/// The rules "nobody changed it for N days": once per quiet period of a lead (a later change starts a new one).
async fn idle_leads(db: &DatabaseConnection) -> ApiResult<()> {
    let due = sql::rows(
        db,
        "SELECT to_jsonb(a) AS rule, to_jsonb(l) AS lead FROM automation_rules a JOIN leads l ON l.workspace_id = a.workspace_id
         WHERE a.enabled AND a.trigger_kind = 'lead_idle' AND l.status NOT IN ('Won', 'Lost') AND l.updated_at < now() - make_interval(days => a.trigger_days)
           AND NOT EXISTS (SELECT 1 FROM automation_runs r WHERE r.rule_id = a.id AND r.lead_id = l.id AND r.created_at >= l.updated_at)
         ORDER BY l.id LIMIT 200",
        vec![],
    )
    .await?;
    for d in &due {
        let (rule, lead) = (&d["rule"], &d["lead"]);
        if holds(sql::s(rule, "cond_field"), sql::s(rule, "cond_operator"), sql::s(rule, "cond_value"), lead) {
            act(db, rule, sql::n(lead, "id"), 0).await?;
        }
    }
    Ok(())
}

/// Runs the action of a rule on a lead and writes the line of the log. `depth` = how many rules led here.
async fn act(db: &DatabaseConnection, rule: &Value, lead_id: i64, depth: i64) -> ApiResult<()> {
    let pid = sql::n(rule, "workspace_id");
    let tx = db.begin().await?;
    // one instance at a time for a rule and a lead: the idle rules of two instances would both run
    sql::run(&tx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", vec![format!("crm-rule-{}-{lead_id}", sql::n(rule, "id")).into()]).await?;
    sql::run(&tx, "SELECT set_config('crm.depth', $1, true)", vec![(depth + 1).to_string().into()]).await?;
    let Some(lead) = sql::one(&tx, "SELECT * FROM leads WHERE id = $1 AND workspace_id = $2", vec![lead_id.into(), pid.into()]).await? else { return Ok(()) };
    if sql::s(rule, "trigger_kind") == "lead_idle"
        && sql::one(&tx, "SELECT 1 AS ran FROM automation_runs r JOIN leads l ON l.id = r.lead_id WHERE r.rule_id = $1 AND r.lead_id = $2 AND r.created_at >= l.updated_at", vec![sql::n(rule, "id").into(), lead_id.into()]).await?.is_some()
    {
        return Ok(());
    }
    let (ok, detail) = match action(&tx, rule, &lead, pid).await {
        Ok(detail) => (true, detail),
        Err(detail) => (false, detail),
    };
    sql::run(
        &tx,
        "INSERT INTO automation_runs (workspace_id, rule_id, lead_id, lead_name, ok, detail) VALUES ($1, $2, $3, $4, $5, $6)",
        vec![pid.into(), sql::n(rule, "id").into(), lead_id.into(), sql::s(&lead, "name").into(), ok.into(), detail.into()],
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// What the action did, or why it could not (English, the cabinet translates it).
async fn action<C: ConnectionTrait>(tx: &C, rule: &Value, lead: &Value, pid: i64) -> Result<String, String> {
    let value = sql::s(rule, "action_value");
    let id = sql::n(lead, "id");
    let failed = |_| "The change could not be saved".to_string();
    match parse::<ActionKind>(sql::s(rule, "action_kind")) {
        Some(ActionKind::SetLeadStatus) => {
            if sql::s(lead, "status") == value {
                return Ok("Already in this stage".into());
            }
            // a closed lead needs a reason
            sql::run(
                tx,
                "UPDATE leads SET status = $1, outcome_reason = CASE WHEN $1 IN ('Won', 'Lost') THEN coalesce(outcome_reason, $2) END, updated_at = now() WHERE id = $3",
                vec![value.into(), format!("Automation: {}", sql::s(rule, "name")).into(), id.into()],
            )
            .await
            .map_err(failed)?;
            Ok("Stage changed".into())
        }
        Some(ActionKind::AssignOwner) => {
            if sql::s(lead, "owner") == value {
                return Ok("Already the owner".into());
            }
            sql::run(tx, "UPDATE leads SET owner = $1, updated_at = now() WHERE id = $2", vec![value.into(), id.into()]).await.map_err(failed)?;
            Ok("Owner assigned".into())
        }
        Some(ActionKind::CreateTask) => {
            sql::run(
                tx,
                "INSERT INTO tasks (workspace_id, title, description, due_date, priority, assignee, status) VALUES ($1, $2, $3, current_date + 1, 'medium', nullif($4, ''), 'todo')",
                vec![pid.into(), value.into(), integrations::contact_line(lead).into(), sql::s(lead, "owner").into()],
            )
            .await
            .map_err(failed)?;
            Ok("Task created".into())
        }
        Some(ActionKind::NotifyTelegram) => {
            let ready = sql::one(tx, "SELECT 1 AS ok FROM integrations WHERE workspace_id = $1 AND telegram_token <> '' AND telegram_chat <> ''", vec![pid.into()]).await.map_err(failed)?.is_some();
            if !ready {
                return Err("Telegram is not connected".into());
            }
            queue(tx, pid, None, "telegram", "", &json!({ "lead_id": id, "text": fill(value, lead) })).await.map_err(failed)?;
            Ok("Telegram message queued".into())
        }
        Some(ActionKind::NotifyEmail) => {
            queue(tx, pid, None, "email", value, &json!({ "lead_id": id, "rule": sql::s(rule, "name") })).await.map_err(failed)?;
            Ok("E-mail queued".into())
        }
        None => Err("Unknown action".into()),
    }
}

/// `{name}`, `{company}`, `{phone}`, `{email}`, `{stage}`, `{owner}`, `{note}` of a message; a placeholder inside a value stays as it is (one pass).
#[must_use]
pub fn fill(text: &str, lead: &Value) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let tail = &rest[open..];
        let hit = tail.find('}').and_then(|close| {
            let column = match &tail[1..close] {
                "stage" => "status",
                k @ ("name" | "company" | "phone" | "email" | "owner" | "note") => k,
                _ => return None,
            };
            Some((close, sql::s(lead, column)))
        });
        if let Some((close, value)) = hit {
            out.push_str(value);
            rest = &tail[close + 1..];
        } else {
            out.push('{');
            rest = &tail[1..];
        }
    }
    out.push_str(rest);
    out
}

/// Puts a message into the queue.
pub async fn queue<C: ConnectionTrait>(db: &C, pid: i64, webhook: Option<i64>, channel: &str, target: &str, body: &Value) -> ApiResult<()> {
    sql::run(db, "INSERT INTO deliveries (workspace_id, webhook_id, channel, target, body) VALUES ($1, $2, $3, $4, $5)", vec![pid.into(), webhook.into(), channel.into(), target.into(), body.clone().into()]).await?;
    Ok(())
}

/// Sends what is due. A row is first moved 5 minutes ahead, so a crash while sending only delays it.
async fn deliver(ctx: &AppContext) -> ApiResult<()> {
    let db = &ctx.db;
    let due = sql::rows(
        db,
        "UPDATE deliveries SET attempts = attempts + 1, next_at = now() + interval '5 minutes'
         WHERE id IN (SELECT id FROM deliveries WHERE state = 'waiting' AND next_at <= now() ORDER BY next_at LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *",
        vec![],
    )
    .await?;
    for d in &due {
        let id = sql::n(d, "id");
        match integrations::send(ctx, d).await {
            Ok(()) => sql::run(db, "UPDATE deliveries SET state = 'sent', error = '' WHERE id = $1", vec![id.into()]).await?,
            Err(error) => {
                let error: String = error.chars().take(300).collect();
                match usize::try_from(sql::n(d, "attempts") - 1).ok().and_then(|i| RETRY_MINUTES.get(i)) {
                    Some(m) => sql::run(db, "UPDATE deliveries SET error = $1, next_at = now() + make_interval(mins => $2::integer) WHERE id = $3", vec![error.into(), (*m as i32).into(), id.into()]).await?,
                    None => sql::run(db, "UPDATE deliveries SET state = 'failed', error = $1 WHERE id = $2", vec![error.into(), id.into()]).await?,
                }
            }
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(trigger: &str, field: &str, op: &str, value: &str) -> Value {
        json!({ "trigger_kind": trigger, "cond_field": field, "cond_operator": op, "cond_value": value })
    }
    fn lead(status: &str, score: i64) -> Value {
        json!({ "status": status, "qualification_score": score, "name": "Ada", "phone": "+1" })
    }

    #[test]
    fn a_condition_is_compared_by_its_type() {
        assert!(holds("qualification_score", "greater_than", "80", &lead("New", 81)));
        assert!(!holds("qualification_score", "greater_than", "80", &lead("New", 80)));
        assert!(holds("qualification_score", "less_than", "9", &lead("New", 8)));
        assert!(holds("lead_status", "not_equals", "Won", &lead("New", 0)));
        assert!(holds("always", "equals", "", &lead("New", 0)));
        assert!(!holds("nope", "equals", "", &lead("New", 0)));
    }

    #[test]
    fn a_changed_rule_runs_when_its_condition_starts_to_hold() {
        let r = rule("lead_changed", "qualification_score", "greater_than", "80");
        assert!(answers(&r, &json!({ "kind": "lead.updated", "before": lead("New", 10), "after": lead("New", 90) })));
        assert!(!answers(&r, &json!({ "kind": "lead.updated", "before": lead("New", 85), "after": lead("New", 90) })));
        assert!(answers(&r, &json!({ "kind": "lead.created", "before": null, "after": lead("New", 90) })));
    }

    #[test]
    fn a_trigger_answers_its_own_event_only() {
        let created = json!({ "kind": "lead.created", "before": null, "after": lead("New", 0) });
        let moved = json!({ "kind": "lead.stage_changed", "before": lead("New", 0), "after": lead("Won", 0) });
        assert!(answers(&rule("lead_created", "always", "equals", ""), &created));
        assert!(!answers(&rule("lead_created", "always", "equals", ""), &moved));
        assert!(answers(&rule("stage_changed", "lead_status", "equals", "Won"), &moved));
        assert!(!answers(&rule("lead_idle", "always", "equals", ""), &created));
    }

    #[test]
    fn a_message_is_filled_once() {
        let l = json!({ "name": "{phone}", "phone": "+1", "status": "New" });
        assert_eq!(fill("New: {name}, {phone} ({stage}) {other} {", &l), "New: {phone}, +1 (New) {other} {");
    }
}
