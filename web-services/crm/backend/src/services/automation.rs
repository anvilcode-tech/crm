//! Automation rules: when something happens to a lead (the trigger) and a condition holds, do one action. Here they are stored and edited; `engine.rs` runs them.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{leads::STAGES, sql, util::id_of};
use crate::{api::{ApiError, ApiResult}, models::_entities::automation_rules};

const WHAT: &str = "Automation rule";

/// What starts a rule.
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Trigger {
    /// any change, also a new lead: the rule runs when its condition starts to hold
    #[default]
    LeadChanged,
    LeadCreated,
    StageChanged,
    /// an open lead nobody changed for `days` days
    LeadIdle,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Field {
    /// no condition
    Always,
    LeadStatus,
    QualificationScore,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Operator {
    Equals,
    NotEquals,
    GreaterThan,
    LessThan,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    SetLeadStatus,
    AssignOwner,
    CreateTask,
    NotifyTelegram,
    NotifyEmail,
}

#[derive(Debug, Deserialize)]
pub struct Condition {
    pub field: Field,
    pub operator: Operator,
    pub value: String,
}

#[derive(Debug, Deserialize)]
pub struct Action {
    pub kind: ActionKind,
    pub value: String,
}

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    #[serde(default)]
    pub trigger: Trigger,
    #[serde(default)]
    pub days: i32,
    pub condition: Condition,
    pub action: Action,
}

fn word<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
}

/// A stored word as its enum.
#[must_use]
pub fn parse<T: for<'de> Deserialize<'de>>(s: &str) -> Option<T> {
    serde_json::from_value(Value::String(s.to_string())).ok()
}

fn view(m: &automation_rules::Model) -> Value {
    json!({
        "id": m.id.to_string(), "name": m.name, "trigger": m.trigger_kind, "days": m.trigger_days,
        "condition": { "field": m.cond_field, "operator": m.cond_operator, "value": m.cond_value },
        "action": { "kind": m.action_kind, "value": m.action_value },
        "enabled": m.enabled,
    })
}

/// (name, condition value, action value) after the checks.
fn validate(input: &Input) -> ApiResult<(String, String, String)> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Rule name is required"));
    }
    if name.chars().count() > 120 {
        return Err(ApiError::bad_request("Rule name must be 120 characters or fewer"));
    }
    if input.trigger == Trigger::LeadIdle && !(1..=365).contains(&input.days) {
        return Err(ApiError::bad_request("Days must be from 1 to 365"));
    }
    let always = input.condition.field == Field::Always;
    let value = if always { String::new() } else { input.condition.value.trim().to_string() };
    if value.is_empty() && !always {
        return Err(ApiError::bad_request("Condition value is required"));
    }
    if value.chars().count() > 200 {
        return Err(ApiError::bad_request("Condition value must be 200 characters or fewer"));
    }
    let statuses = || ApiError::bad_request(format!("Lead status must be one of: {}", STAGES.join(", ")));
    match (input.condition.field, input.condition.operator) {
        (Field::Always, _) => {}
        (Field::LeadStatus, Operator::Equals | Operator::NotEquals) => {
            if !STAGES.contains(&value.as_str()) {
                return Err(statuses());
            }
        }
        (Field::QualificationScore, _) => {
            let score_error = || ApiError::bad_request("Qualification score must be an integer from 0 to 100");
            let score = value.parse::<u8>().map_err(|_| score_error())?;
            if score > 100 {
                return Err(score_error());
            }
        }
        (Field::LeadStatus, _) => return Err(ApiError::bad_request("Lead status supports only equals and not_equals")),
    }
    let action_value = input.action.value.trim().to_string();
    if action_value.is_empty() {
        return Err(ApiError::bad_request("Action value is required"));
    }
    match input.action.kind {
        ActionKind::SetLeadStatus => {
            if !STAGES.contains(&action_value.as_str()) {
                return Err(statuses());
            }
        }
        ActionKind::NotifyEmail => {
            if !super::util::valid_email(&action_value) {
                return Err(ApiError::bad_request("Choose a member of the workspace"));
            }
        }
        ActionKind::NotifyTelegram => {
            if action_value.chars().count() > 1000 {
                return Err(ApiError::bad_request("Message must be 1000 characters or fewer"));
            }
        }
        ActionKind::AssignOwner | ActionKind::CreateTask => {
            if action_value.chars().count() > 200 {
                return Err(ApiError::bad_request("Action value must be 200 characters or fewer"));
            }
        }
    }
    Ok((name, value, action_value))
}

fn days_of(input: &Input) -> i32 {
    if input.trigger == Trigger::LeadIdle { input.days } else { 0 }
}

/// A rule writes only to the people of its workspace: the CRM is not a way to send mail to strangers.
async fn check_recipient(db: &DatabaseConnection, pid: i64, input: &Input, email: &str) -> ApiResult<()> {
    if input.action.kind != ActionKind::NotifyEmail || is_member(db, pid, email).await? {
        return Ok(());
    }
    Err(ApiError::bad_request("Choose a member of the workspace"))
}

pub async fn is_member(db: &DatabaseConnection, pid: i64, email: &str) -> ApiResult<bool> {
    Ok(sql::one(db, "SELECT 1 AS ok FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND lower(u.email) = lower($2)", vec![pid.into(), email.into()]).await?.is_some())
}

/// `GET /automation/runs`: what the rules did, newest first.
pub async fn runs(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    sql::rows(
        db,
        "SELECT r.id::text, r.created_at, r.rule_id::text, a.name AS rule_name, r.lead_id::text, r.lead_name, r.ok, r.detail, EXISTS (SELECT 1 FROM leads l WHERE l.id = r.lead_id) AS lead_exists
         FROM automation_runs r JOIN automation_rules a ON a.id = r.rule_id WHERE r.workspace_id = $1 ORDER BY r.id DESC LIMIT 100",
        vec![pid.into()],
    )
    .await
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<automation_rules::Model> {
    automation_rules::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

/// Sorted by name (case-insensitive), then id.
pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    let mut rows = automation_rules::Entity::find().filter(automation_rules::Column::WorkspaceId.eq(pid)).order_by_asc(automation_rules::Column::Id).all(db).await?;
    rows.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.id.cmp(&b.id)));
    Ok(rows.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

/// A new rule is disabled.
pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Value> {
    let (name, value, action_value) = validate(&input)?;
    check_recipient(db, pid, &input, &action_value).await?;
    let row = automation_rules::ActiveModel { workspace_id: Set(pid),
        trigger_kind: Set(word(&input.trigger)),
        trigger_days: Set(days_of(&input)),
        name: Set(name),
        cond_field: Set(word(&input.condition.field)),
        cond_operator: Set(word(&input.condition.operator)),
        cond_value: Set(value),
        action_kind: Set(word(&input.action.kind)),
        action_value: Set(action_value),
        enabled: Set(false),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(view(&row))
}

/// Edits name, condition and action; the rule keeps its enabled state.
pub async fn replace(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Value> {
    let (name, value, action_value) = validate(&input)?;
    check_recipient(db, pid, &input, &action_value).await?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.name = Set(name);
    am.trigger_kind = Set(word(&input.trigger));
    am.trigger_days = Set(days_of(&input));
    am.cond_field = Set(word(&input.condition.field));
    am.cond_operator = Set(word(&input.condition.operator));
    am.cond_value = Set(value);
    am.action_kind = Set(word(&input.action.kind));
    am.action_value = Set(action_value);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn set_enabled(db: &DatabaseConnection, pid: i64, id: &str, enabled: bool) -> ApiResult<Value> {
    let mut am = find(db, pid, id).await?.into_active_model();
    am.enabled = Set(enabled);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    automation_rules::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(field: Field, op: Operator, value: &str, kind: ActionKind, action: &str) -> Input {
        Input { name: " Rule ".into(), trigger: Trigger::LeadChanged, days: 0, condition: Condition { field, operator: op, value: value.into() }, action: Action { kind, value: action.into() } }
    }

    #[test]
    fn a_valid_rule_is_trimmed() {
        let i = input(Field::QualificationScore, Operator::GreaterThan, " 80 ", ActionKind::AssignOwner, " alex ");
        assert_eq!(validate(&i).unwrap(), ("Rule".into(), "80".into(), "alex".into()));
    }

    #[test]
    fn the_condition_and_action_are_checked_against_the_field() {
        let err = |i: Input| validate(&i).unwrap_err().error;
        assert_eq!(err(input(Field::LeadStatus, Operator::GreaterThan, "New", ActionKind::CreateTask, "x")), "Lead status supports only equals and not_equals");
        assert_eq!(err(input(Field::LeadStatus, Operator::Equals, "Maybe", ActionKind::CreateTask, "x")), "Lead status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost");
        assert_eq!(err(input(Field::QualificationScore, Operator::Equals, "101", ActionKind::CreateTask, "x")), "Qualification score must be an integer from 0 to 100");
        assert_eq!(err(input(Field::QualificationScore, Operator::Equals, "abc", ActionKind::CreateTask, "x")), "Qualification score must be an integer from 0 to 100");
        assert_eq!(err(input(Field::LeadStatus, Operator::Equals, "New", ActionKind::SetLeadStatus, "Nope")), "Lead status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost");
        assert_eq!(err(input(Field::LeadStatus, Operator::Equals, "New", ActionKind::CreateTask, " ")), "Action value is required");
        assert_eq!(err(input(Field::LeadStatus, Operator::Equals, "New", ActionKind::NotifyEmail, "nobody")), "Choose a member of the workspace");
        let idle = Input { trigger: Trigger::LeadIdle, ..input(Field::Always, Operator::Equals, "", ActionKind::CreateTask, "Call") };
        assert_eq!(err(idle), "Days must be from 1 to 365");
    }

    #[test]
    fn a_rule_without_a_condition_needs_no_value() {
        assert_eq!(validate(&input(Field::Always, Operator::Equals, "ignored", ActionKind::CreateTask, "Call")).unwrap(), ("Rule".into(), String::new(), "Call".into()));
    }

    #[test]
    fn the_words_round_trip() {
        assert_eq!(word(&Operator::NotEquals), "not_equals");
        assert_eq!(parse::<Field>("lead_status"), Some(Field::LeadStatus));
        assert_eq!(parse::<Field>("nope"), None);
    }
}
