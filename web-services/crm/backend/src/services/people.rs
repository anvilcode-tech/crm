//! People of a workspace (CRM-10): departments, positions and what every member costs. A department holds positions; a member has one position (or none), a monthly
//! salary and the hours of a month, so the cost of an hour is the salary divided by those hours. Everybody in the workspace sees the departments, the positions and who
//! holds which; only the owner and the admins see money (salaries, default salaries, payroll, the cost of an hour): for a plain member those fields are `null`.
use std::collections::HashMap;

use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{
    account::handle_of,
    util::{id_of, iso},
    workspaces::{invite_role, Scope},
};
use crate::{
    api::{ApiError, ApiResult},
    models::_entities::{departments, positions, tasks, users, workspace_members},
};

/// The hours of a month a new member starts with (the usual full-time month).
pub const DEFAULT_HOURS: i32 = 165;

/// The cost of an hour in minor units: the salary over the hours of a month, rounded down; none without hours.
#[must_use]
pub fn hour_cost(salary_minor: i64, hours: i32) -> i64 {
    if hours <= 0 { 0 } else { salary_minor / i64::from(hours) }
}

fn name_of(v: &str, what: &str) -> ApiResult<String> {
    let name = v.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request(format!("{what} name is required")));
    }
    if name.chars().count() > 80 {
        return Err(ApiError::bad_request(format!("{what} name must be no longer than 80 characters")));
    }
    Ok(name)
}

fn money_of(v: Option<i64>, what: &str) -> ApiResult<Option<i64>> {
    match v {
        Some(n) if n < 0 => Err(ApiError::bad_request(format!("{what} cannot be negative"))),
        other => Ok(other),
    }
}

fn hours_of(v: Option<i32>) -> ApiResult<Option<i32>> {
    match v {
        Some(h) if !(1..=744).contains(&h) => Err(ApiError::bad_request("Hours a month must be between 1 and 744")),
        other => Ok(other),
    }
}

async fn departments_of(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<departments::Model>> {
    Ok(departments::Entity::find().filter(departments::Column::WorkspaceId.eq(pid)).order_by_asc(departments::Column::Id).all(db).await?)
}
async fn positions_of(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<positions::Model>> {
    Ok(positions::Entity::find().filter(positions::Column::WorkspaceId.eq(pid)).order_by_asc(positions::Column::Id).all(db).await?)
}
async fn members_of(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<workspace_members::Model>> {
    Ok(workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(pid)).order_by_asc(workspace_members::Column::Id).all(db).await?)
}

/// The people part of a member: position and department (names and ids), and the money for a manager.
pub async fn member_fields(db: &DatabaseConnection, s: &Scope, m: &workspace_members::Model) -> ApiResult<Value> {
    let pos = match m.position_id {
        Some(id) => positions::Entity::find_by_id(id).one(db).await?,
        None => None,
    };
    let dep = match &pos {
        Some(p) => departments::Entity::find_by_id(p.department_id).one(db).await?,
        None => None,
    };
    let money = s.can_manage();
    Ok(json!({
        "position_id": pos.as_ref().map(|p| p.id.to_string()), "position": pos.as_ref().map(|p| p.name.clone()),
        "department_id": dep.as_ref().map(|d| d.id.to_string()), "department": dep.as_ref().map(|d| d.name.clone()),
        "hours_per_month": m.hours_per_month,
        "salary_minor": money.then_some(m.salary_minor), "hour_cost_minor": money.then(|| hour_cost(m.salary_minor, m.hours_per_month)),
    }))
}

/// `GET /api/crm/team/departments`: every department with its positions, how many people hold each and (for a manager) the payroll.
pub async fn list(db: &DatabaseConnection, s: &Scope) -> ApiResult<Vec<Value>> {
    let members = members_of(db, s.pid).await?;
    let mut held: HashMap<i64, (u64, i64)> = HashMap::new();
    for m in &members {
        if let Some(p) = m.position_id {
            let e = held.entry(p).or_default();
            e.0 += 1;
            e.1 += m.salary_minor;
        }
    }
    let poss = positions_of(db, s.pid).await?;
    let money = s.can_manage();
    Ok(departments_of(db, s.pid)
        .await?
        .iter()
        .map(|d| {
            let mine: Vec<&positions::Model> = poss.iter().filter(|p| p.department_id == d.id).collect();
            let people: u64 = mine.iter().map(|p| held.get(&p.id).map_or(0, |h| h.0)).sum();
            let payroll: i64 = mine.iter().map(|p| held.get(&p.id).map_or(0, |h| h.1)).sum();
            json!({
                "id": d.id.to_string(), "name": d.name, "created_at": iso(d.created_at), "members": people, "payroll_minor": money.then_some(payroll),
                "positions": mine.iter().map(|p| position_view(p, held.get(&p.id).map_or(0, |h| h.0), money)).collect::<Vec<_>>(),
            })
        })
        .collect())
}

fn position_view(p: &positions::Model, members: u64, money: bool) -> Value {
    json!({ "id": p.id.to_string(), "department_id": p.department_id.to_string(), "name": p.name, "members": members, "default_salary_minor": money.then_some(p.default_salary_minor) })
}

#[derive(Debug, Deserialize)]
pub struct DepartmentInput {
    pub name: String,
}

async fn department(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<departments::Model> {
    departments::Entity::find_by_id(id_of(id, "Department")?).one(db).await?.filter(|d| d.workspace_id == s.pid).ok_or_else(|| ApiError::missing("Department"))
}

async fn department_taken(db: &DatabaseConnection, s: &Scope, name: &str, except: Option<i64>) -> ApiResult<bool> {
    Ok(departments_of(db, s.pid).await?.iter().any(|d| d.name.to_lowercase() == name.to_lowercase() && Some(d.id) != except))
}

/// `POST /api/crm/team/departments` (owner or admin).
pub async fn create_department(db: &DatabaseConnection, s: &Scope, input: DepartmentInput) -> ApiResult<Value> {
    s.require_manager()?;
    let name = name_of(&input.name, "Department")?;
    if department_taken(db, s, &name, None).await? {
        return Err(ApiError::conflict("There is already a department with this name"));
    }
    let d = departments::ActiveModel { workspace_id: Set(s.pid), name: Set(name), ..Default::default() }.insert(db).await?;
    Ok(json!({ "id": d.id.to_string(), "name": d.name, "created_at": iso(d.created_at), "members": 0, "payroll_minor": 0, "positions": [] }))
}

/// `PUT /api/crm/team/departments/{id}`: the name (owner or admin).
pub async fn rename_department(db: &DatabaseConnection, s: &Scope, id: &str, input: DepartmentInput) -> ApiResult<()> {
    s.require_manager()?;
    let d = department(db, s, id).await?;
    let name = name_of(&input.name, "Department")?;
    if department_taken(db, s, &name, Some(d.id)).await? {
        return Err(ApiError::conflict("There is already a department with this name"));
    }
    let mut am = d.into_active_model();
    am.name = Set(name);
    am.update(db).await?;
    Ok(())
}

/// `DELETE /api/crm/team/departments/{id}`: with its positions; their people stay without a position (owner or admin).
pub async fn delete_department(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<()> {
    s.require_manager()?;
    let d = department(db, s, id).await?;
    departments::Entity::delete_by_id(d.id).exec(db).await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct PositionInput {
    pub department_id: String,
    pub name: String,
    pub default_salary_minor: Option<i64>,
}

async fn position(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<positions::Model> {
    positions::Entity::find_by_id(id_of(id, "Position")?).one(db).await?.filter(|p| p.workspace_id == s.pid).ok_or_else(|| ApiError::missing("Position"))
}

async fn check_position(db: &DatabaseConnection, s: &Scope, input: &PositionInput, except: Option<i64>) -> ApiResult<(departments::Model, String, i64)> {
    let d = department(db, s, &input.department_id).await?;
    let name = name_of(&input.name, "Position")?;
    let salary = money_of(input.default_salary_minor, "Salary")?.unwrap_or(0);
    let taken = positions_of(db, s.pid).await?.iter().any(|p| p.department_id == d.id && p.name.to_lowercase() == name.to_lowercase() && Some(p.id) != except);
    if taken {
        return Err(ApiError::conflict("There is already a position with this name in the department"));
    }
    Ok((d, name, salary))
}

/// `POST /api/crm/team/positions` (owner or admin).
pub async fn create_position(db: &DatabaseConnection, s: &Scope, input: PositionInput) -> ApiResult<Value> {
    s.require_manager()?;
    let (d, name, salary) = check_position(db, s, &input, None).await?;
    let p = positions::ActiveModel { workspace_id: Set(s.pid), department_id: Set(d.id), name: Set(name), default_salary_minor: Set(salary), ..Default::default() }.insert(db).await?;
    Ok(position_view(&p, 0, true))
}

/// `PUT /api/crm/team/positions/{id}`: department, name and default salary (owner or admin).
pub async fn update_position(db: &DatabaseConnection, s: &Scope, id: &str, input: PositionInput) -> ApiResult<()> {
    s.require_manager()?;
    let p = position(db, s, id).await?;
    let (d, name, salary) = check_position(db, s, &input, Some(p.id)).await?;
    let mut am = p.into_active_model();
    am.department_id = Set(d.id);
    am.name = Set(name);
    am.default_salary_minor = Set(salary);
    am.update(db).await?;
    Ok(())
}

/// `DELETE /api/crm/team/positions/{id}`: its people stay without a position (owner or admin).
pub async fn delete_position(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<()> {
    s.require_manager()?;
    let p = position(db, s, id).await?;
    positions::Entity::delete_by_id(p.id).exec(db).await?;
    Ok(())
}

async fn member(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<workspace_members::Model> {
    workspace_members::Entity::find_by_id(id_of(id, "Member")?).one(db).await?.filter(|m| m.workspace_id == s.pid).ok_or_else(|| ApiError::missing("Member"))
}

/// `GET /api/crm/team/members/{id}`: one member, the person behind them, their people fields and their open tasks (the tasks whose assignee is their name, e-mail or handle).
pub async fn get_member(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<Value> {
    let m = member(db, s, id).await?;
    let u = users::Entity::find_by_id(m.user_id).one(db).await?.ok_or_else(|| ApiError::missing("Member"))?;
    let handle = handle_of(&u.email);
    let names = [u.name.to_lowercase(), u.email.to_lowercase(), handle.to_lowercase(), format!("@{}", handle.to_lowercase())];
    let open_tasks = tasks::Entity::find()
        .filter(tasks::Column::WorkspaceId.eq(s.pid))
        .filter(tasks::Column::Status.ne("done"))
        .all(db)
        .await?
        .iter()
        .filter(|t| t.assignee.as_ref().is_some_and(|a| names.contains(&a.trim().to_lowercase())))
        .count();
    let mut v = json!({
        "id": m.id.to_string(), "user_id": u.pid.to_string(), "name": u.name, "email": u.email, "handle": handle, "role": m.role,
        "joined_at": iso(m.created_at), "me": u.id == s.user.id, "open_tasks": open_tasks, "can_manage": s.can_manage(),
    });
    merge(&mut v, member_fields(db, s, &m).await?);
    Ok(v)
}

/// Adds the fields of `extra` (an object) to `v` (an object).
pub fn merge(v: &mut Value, extra: Value) {
    if let (Some(o), Value::Object(e)) = (v.as_object_mut(), extra) {
        o.extend(e);
    }
}

/// `PATCH /api/crm/team/members/{id}`: what is given changes. `role` (admin or member; the owner keeps it), `position_id` (`""` = none),
/// `salary_minor` (when a position is set and no salary is given, a member without a salary gets the default of the position), `hours_per_month` (1 to 744).
#[derive(Debug, Deserialize)]
pub struct MemberInput {
    pub role: Option<String>,
    pub position_id: Option<String>,
    pub salary_minor: Option<i64>,
    pub hours_per_month: Option<i32>,
}

pub async fn update_member(db: &DatabaseConnection, s: &Scope, id: &str, input: MemberInput) -> ApiResult<()> {
    s.require_manager()?;
    let m = member(db, s, id).await?;
    let salary = money_of(input.salary_minor, "Salary")?;
    let hours = hours_of(input.hours_per_month)?;
    let mut am = m.clone().into_active_model();
    if let Some(role) = input.role {
        if m.role == "owner" {
            if role.trim().to_ascii_lowercase() != "owner" {
                return Err(ApiError::bad_request("The owner keeps the role"));
            }
        } else {
            am.role = Set(invite_role(Some(role))?);
        }
    }
    if let Some(pos) = input.position_id {
        if pos.trim().is_empty() {
            am.position_id = Set(None);
        } else {
            let p = position(db, s, &pos).await?;
            if salary.is_none() && m.salary_minor == 0 {
                am.salary_minor = Set(p.default_salary_minor);
            }
            am.position_id = Set(Some(p.id));
        }
    }
    if let Some(v) = salary {
        am.salary_minor = Set(v);
    }
    if let Some(h) = hours {
        am.hours_per_month = Set(h);
    }
    am.update(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_hour_costs_the_salary_over_the_hours() {
        assert_eq!(hour_cost(25_000_000, 165), 151_515);
        assert_eq!(hour_cost(0, 165), 0);
        assert_eq!(hour_cost(100, 0), 0);
    }

    #[test]
    fn names_money_and_hours_are_checked() {
        assert_eq!(name_of("  Sales ", "Department").unwrap(), "Sales");
        assert_eq!(name_of(" ", "Department").unwrap_err().error, "Department name is required");
        assert_eq!(money_of(Some(-1), "Salary").unwrap_err().error, "Salary cannot be negative");
        assert_eq!(hours_of(Some(0)).unwrap_err().error, "Hours a month must be between 1 and 744");
        assert_eq!(hours_of(Some(165)).unwrap(), Some(165));
    }
}
