//! Automation rules: a condition on a lead and an action. They are stored, edited and switched on and off; nothing runs them yet (as in the legacy service).
use sea_orm::{ActiveModelTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{leads::STAGES, util::id_of};
use crate::{api::{ApiError, ApiResult}, models::_entities::automation_rules};

const WHAT: &str = "Automation rule";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Field {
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
    pub condition: Condition,
    pub action: Action,
}

fn word<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
}

#[cfg(test)]
fn parse<T: for<'de> Deserialize<'de>>(s: &str) -> Option<T> {
    serde_json::from_value(Value::String(s.to_string())).ok()
}

fn view(m: &automation_rules::Model) -> Value {
    json!({
        "id": m.id.to_string(), "name": m.name,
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
    let value = input.condition.value.trim().to_string();
    if value.is_empty() {
        return Err(ApiError::bad_request("Condition value is required"));
    }
    if value.chars().count() > 200 {
        return Err(ApiError::bad_request("Condition value must be 200 characters or fewer"));
    }
    let statuses = || ApiError::bad_request(format!("Lead status must be one of: {}", STAGES.join(", ")));
    match (input.condition.field, input.condition.operator) {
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
        ActionKind::AssignOwner | ActionKind::CreateTask => {
            if action_value.chars().count() > 200 {
                return Err(ApiError::bad_request("Action value must be 200 characters or fewer"));
            }
        }
    }
    Ok((name, value, action_value))
}

async fn find(db: &DatabaseConnection, id: &str) -> ApiResult<automation_rules::Model> {
    automation_rules::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.ok_or_else(|| ApiError::missing(WHAT))
}

/// Sorted by name (case-insensitive), then id.
pub async fn list(db: &DatabaseConnection) -> ApiResult<Vec<Value>> {
    let mut rows = automation_rules::Entity::find().order_by_asc(automation_rules::Column::Id).all(db).await?;
    rows.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.id.cmp(&b.id)));
    Ok(rows.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, id).await?))
}

/// A new rule is disabled.
pub async fn create(db: &DatabaseConnection, input: Input) -> ApiResult<Value> {
    let (name, value, action_value) = validate(&input)?;
    let row = automation_rules::ActiveModel {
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
pub async fn replace(db: &DatabaseConnection, id: &str, input: Input) -> ApiResult<Value> {
    let (name, value, action_value) = validate(&input)?;
    let mut am = find(db, id).await?.into_active_model();
    am.name = Set(name);
    am.cond_field = Set(word(&input.condition.field));
    am.cond_operator = Set(word(&input.condition.operator));
    am.cond_value = Set(value);
    am.action_kind = Set(word(&input.action.kind));
    am.action_value = Set(action_value);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn set_enabled(db: &DatabaseConnection, id: &str, enabled: bool) -> ApiResult<Value> {
    let mut am = find(db, id).await?.into_active_model();
    am.enabled = Set(enabled);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, id: &str) -> ApiResult<()> {
    let row = find(db, id).await?;
    automation_rules::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(field: Field, op: Operator, value: &str, kind: ActionKind, action: &str) -> Input {
        Input { name: " Rule ".into(), condition: Condition { field, operator: op, value: value.into() }, action: Action { kind, value: action.into() } }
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
    }

    #[test]
    fn the_words_round_trip() {
        assert_eq!(word(&Operator::NotEquals), "not_equals");
        assert_eq!(parse::<Field>("lead_status"), Some(Field::LeadStatus));
        assert_eq!(parse::<Field>("nope"), None);
    }
}
