//! Organizations, workspaces and their members: the isolation of the SaaS. A client signs up, creates a workspace (the first one makes their organization) and invites people to
//! it; every CRM record belongs to one workspace. A request of the cabinet names its workspace in the header `X-Workspace` (the id); without it the first workspace of the person is
//! taken. A person who is not a member of the workspace gets 404 `Workspace not found`, the same as a workspace that does not exist, so ids of other clients tell nothing.
//!
//! Roles inside a workspace: `owner` (made it; one per workspace, cannot be removed), `admin` (manages the team and the workspace) and `member` (works with the data).
use axum::{extract::FromRequestParts, http::request::Parts};
use loco_rs::prelude::AppContext;
use sea_orm::{ActiveModelTrait, ColumnTrait, ConnectionTrait, DatabaseConnection, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{account::handle_of, util::{id_of, iso, text, valid_email}, viewer::identify};
use crate::{
    api::{ApiError, ApiResult},
    models::_entities::{organizations, workspace_invites, workspace_members, workspaces, users},
};

pub const ROLES: [&str; 3] = ["owner", "admin", "member"];
/// The roles an invitation may give (there is one owner).
pub const INVITE_ROLES: [&str; 2] = ["admin", "member"];
pub const CURRENCIES: [&str; 5] = ["RUB", "USD", "EUR", "KZT", "BYN"];
pub const HEADER: &str = "x-workspace";
const WHAT: &str = "Workspace";

/// The workspace of a request and the person in it.
pub struct Scope {
    pub user: users::Model,
    pub workspace: workspaces::Model,
    pub role: String,
    pub pid: i64,
}

impl Scope {
    #[must_use]
    pub fn can_manage(&self) -> bool {
        matches!(self.role.as_str(), "owner" | "admin")
    }

    /// # Errors
    /// 403 when the person is a plain member.
    pub fn require_manager(&self) -> ApiResult<()> {
        if self.can_manage() { Ok(()) } else { Err(ApiError::new(axum::http::StatusCode::FORBIDDEN, "Only the owner or an admin of the workspace can do this")) }
    }
}

impl FromRequestParts<AppContext> for Scope {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, ctx: &AppContext) -> Result<Self, ApiError> {
        let (user, _) = identify(ctx, parts).await?;
        let wanted = parts.headers.get(HEADER).and_then(|v| v.to_str().ok()).map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
        scope_of(&ctx.db, user, wanted.as_deref()).await
    }
}

/// The scope of a person for a workspace id (or their first workspace).
///
/// # Errors
/// 404 for a workspace that is not theirs, 409 `Create a workspace first` when they have none.
pub async fn scope_of(db: &DatabaseConnection, user: users::Model, wanted: Option<&str>) -> ApiResult<Scope> {
    accept_invites(db, &user).await?;
    let membership = match wanted {
        Some(id) => {
            let pid = id_of(id, WHAT)?;
            workspace_members::Entity::find().filter(workspace_members::Column::UserId.eq(user.id)).filter(workspace_members::Column::WorkspaceId.eq(pid)).one(db).await?.ok_or_else(|| ApiError::missing(WHAT))?
        }
        None => workspace_members::Entity::find()
            .filter(workspace_members::Column::UserId.eq(user.id))
            .order_by_asc(workspace_members::Column::Id)
            .one(db)
            .await?
            .ok_or_else(|| ApiError::conflict("Create a workspace first"))?,
    };
    let workspace = workspaces::Entity::find_by_id(membership.workspace_id).one(db).await?.ok_or_else(|| ApiError::missing(WHAT))?;
    Ok(Scope { pid: workspace.id, user, workspace, role: membership.role })
}

/// Invitations to the address of the person become memberships (the address is confirmed: the session check requires it).
async fn accept_invites(db: &DatabaseConnection, user: &users::Model) -> ApiResult<()> {
    let invites = workspace_invites::Entity::find().filter(workspace_invites::Column::Email.eq(user.email.to_lowercase())).all(db).await?;
    for inv in invites {
        let exists = workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(inv.workspace_id)).filter(workspace_members::Column::UserId.eq(user.id)).count(db).await? > 0;
        if !exists {
            workspace_members::ActiveModel { workspace_id: Set(inv.workspace_id), user_id: Set(user.id), role: Set(inv.role.clone()), ..Default::default() }.insert(db).await?;
        }
        workspace_invites::Entity::delete_by_id(inv.id).exec(db).await?;
    }
    Ok(())
}

// --- workspaces ----------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct WorkspaceInput {
    pub name: String,
    pub description: Option<String>,
    pub currency: Option<String>,
}

fn workspace_view(p: &workspaces::Model, org: Option<&organizations::Model>, role: &str, members: u64) -> Value {
    json!({
        "id": p.id.to_string(), "name": p.name, "description": p.description, "currency": p.currency, "created_at": iso(p.created_at),
        "organization": org.map(|o| json!({ "id": o.id.to_string(), "name": o.name })), "role": role, "members": members,
    })
}

fn check_workspace(input: WorkspaceInput) -> ApiResult<(String, String, String)> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Workspace name is required"));
    }
    if name.chars().count() > 80 {
        return Err(ApiError::bad_request("Workspace name must be no longer than 80 characters"));
    }
    let currency = input.currency.map(|c| c.trim().to_ascii_uppercase()).filter(|c| !c.is_empty()).unwrap_or_else(|| "RUB".into());
    if !CURRENCIES.contains(&currency.as_str()) {
        return Err(ApiError::bad_request(format!("Currency must be one of: {}", CURRENCIES.join(", "))));
    }
    Ok((name, text(input.description), currency))
}

async fn members_of(db: &DatabaseConnection, pid: i64) -> ApiResult<u64> {
    Ok(workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(pid)).count(db).await?)
}

/// `GET /api/crm/workspaces`: the workspaces of the person, the oldest membership first.
pub async fn list(db: &DatabaseConnection, user: &users::Model) -> ApiResult<Vec<Value>> {
    accept_invites(db, user).await?;
    let memberships = workspace_members::Entity::find().filter(workspace_members::Column::UserId.eq(user.id)).order_by_asc(workspace_members::Column::Id).all(db).await?;
    let mut out = Vec::with_capacity(memberships.len());
    for m in memberships {
        if let Some(p) = workspaces::Entity::find_by_id(m.workspace_id).one(db).await? {
            let org = organizations::Entity::find_by_id(p.organization_id).one(db).await?;
            out.push(workspace_view(&p, org.as_ref(), &m.role, members_of(db, p.id).await?));
        }
    }
    Ok(out)
}

/// The organization a person owns, made with their first workspace.
async fn own_organization(db: &DatabaseConnection, user: &users::Model) -> ApiResult<organizations::Model> {
    if let Some(o) = organizations::Entity::find().filter(organizations::Column::OwnerId.eq(user.id)).order_by_asc(organizations::Column::Id).one(db).await? {
        return Ok(o);
    }
    let name = if user.name.trim().is_empty() { handle_of(&user.email) } else { user.name.trim().to_string() };
    Ok(organizations::ActiveModel { name: Set(name), owner_id: Set(Some(user.id)), ..Default::default() }.insert(db).await?)
}

/// `POST /api/crm/workspaces`: a new workspace of the person's organization, with them as the owner.
pub async fn create(db: &DatabaseConnection, user: &users::Model, input: WorkspaceInput) -> ApiResult<Value> {
    let (name, description, currency) = check_workspace(input)?;
    let org = own_organization(db, user).await?;
    let p = workspaces::ActiveModel { organization_id: Set(org.id), name: Set(name), description: Set(description), currency: Set(currency), ..Default::default() }.insert(db).await?;
    workspace_members::ActiveModel { workspace_id: Set(p.id), user_id: Set(user.id), role: Set("owner".into()), ..Default::default() }.insert(db).await?;
    Ok(workspace_view(&p, Some(&org), "owner", 1))
}

/// `GET /api/crm/workspace`: the workspace of the request.
pub async fn current(db: &DatabaseConnection, s: &Scope) -> ApiResult<Value> {
    let org = organizations::Entity::find_by_id(s.workspace.organization_id).one(db).await?;
    Ok(workspace_view(&s.workspace, org.as_ref(), &s.role, members_of(db, s.pid).await?))
}

/// `PUT /api/crm/workspace`: name, description and currency (owner or admin).
pub async fn update(db: &DatabaseConnection, s: &Scope, input: WorkspaceInput) -> ApiResult<Value> {
    s.require_manager()?;
    let (name, description, currency) = check_workspace(input)?;
    let mut am = s.workspace.clone().into_active_model();
    am.name = Set(name);
    am.description = Set(description);
    am.currency = Set(currency);
    let p = am.update(db).await?;
    let org = organizations::Entity::find_by_id(p.organization_id).one(db).await?;
    Ok(workspace_view(&p, org.as_ref(), &s.role, members_of(db, s.pid).await?))
}

/// `DELETE /api/crm/workspace`: the workspace and every record in it (only the owner).
pub async fn delete(db: &DatabaseConnection, s: &Scope) -> ApiResult<()> {
    if s.role != "owner" {
        return Err(ApiError::new(axum::http::StatusCode::FORBIDDEN, "Only the owner can delete the workspace"));
    }
    workspaces::Entity::delete_by_id(s.pid).exec(db).await?;
    Ok(())
}

// --- the team of a workspace --------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct InviteInput {
    pub email: String,
    pub role: Option<String>,
}

pub fn invite_role(role: Option<String>) -> ApiResult<String> {
    let role = role.map(|r| r.trim().to_ascii_lowercase()).filter(|r| !r.is_empty()).unwrap_or_else(|| "member".into());
    if !INVITE_ROLES.contains(&role.as_str()) {
        return Err(ApiError::bad_request(format!("Role must be one of: {}", INVITE_ROLES.join(", "))));
    }
    Ok(role)
}

/// `GET /api/crm/team`: the members (with the person behind each, their position, department and, for a manager, their cost: people.rs) and the open invitations.
pub async fn team(db: &DatabaseConnection, s: &Scope) -> ApiResult<Value> {
    let rows = workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(s.pid)).order_by_asc(workspace_members::Column::Id).all(db).await?;
    let mut members = Vec::with_capacity(rows.len());
    for m in rows {
        if let Some(u) = users::Entity::find_by_id(m.user_id).one(db).await? {
            let mut v = json!({
                "id": m.id.to_string(), "user_id": u.pid.to_string(), "name": u.name, "email": u.email, "handle": handle_of(&u.email), "role": m.role,
                "joined_at": iso(m.created_at), "me": u.id == s.user.id,
            });
            super::people::merge(&mut v, super::people::member_fields(db, s, &m).await?);
            members.push(v);
        }
    }
    let invites: Vec<Value> = workspace_invites::Entity::find()
        .filter(workspace_invites::Column::WorkspaceId.eq(s.pid))
        .order_by_asc(workspace_invites::Column::Id)
        .all(db)
        .await?
        .iter()
        .map(|i| json!({ "id": i.id.to_string(), "email": i.email, "role": i.role, "created_at": iso(i.created_at) }))
        .collect();
    Ok(json!({ "members": members, "invites": invites, "role": s.role, "can_manage": s.can_manage() }))
}

/// Whether an address may sign up: `SIGNUP=invited` (an own installation) lets in only the ones invited into a workspace, anything else everybody.
pub async fn may_sign_up(db: &DatabaseConnection, email: &str) -> ApiResult<bool> {
    if std::env::var("SIGNUP").map_or(true, |v| v.trim() != "invited") {
        return Ok(true);
    }
    Ok(workspace_invites::Entity::find().filter(workspace_invites::Column::Email.eq(email.trim().to_lowercase())).count(db).await? > 0)
}

/// `POST /api/crm/team/invites`: a person with an account joins at once; an address without one waits as an invitation until it signs up.
pub async fn invite(db: &DatabaseConnection, s: &Scope, input: InviteInput) -> ApiResult<Value> {
    s.require_manager()?;
    let email = input.email.trim().to_lowercase();
    if !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    let role = invite_role(input.role)?;
    if let Some(u) = users::Entity::find().filter(users::Column::Email.eq(email.clone())).one(db).await? {
        if workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(s.pid)).filter(workspace_members::Column::UserId.eq(u.id)).count(db).await? > 0 {
            return Err(ApiError::conflict("This person is already in the workspace"));
        }
        workspace_members::ActiveModel { workspace_id: Set(s.pid), user_id: Set(u.id), role: Set(role.clone()), ..Default::default() }.insert(db).await?;
        return Ok(json!({ "status": "added", "email": email, "role": role }));
    }
    if workspace_invites::Entity::find().filter(workspace_invites::Column::WorkspaceId.eq(s.pid)).filter(workspace_invites::Column::Email.eq(email.clone())).count(db).await? > 0 {
        return Err(ApiError::conflict("This address is already invited"));
    }
    workspace_invites::ActiveModel { workspace_id: Set(s.pid), email: Set(email.clone()), role: Set(role.clone()), invited_by: Set(Some(s.user.id)), ..Default::default() }.insert(db).await?;
    Ok(json!({ "status": "invited", "email": email, "role": role }))
}

pub async fn cancel_invite(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<()> {
    s.require_manager()?;
    let row = workspace_invites::Entity::find_by_id(id_of(id, "Invitation")?).one(db).await?.filter(|i| i.workspace_id == s.pid).ok_or_else(|| ApiError::missing("Invitation"))?;
    workspace_invites::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

async fn member(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<workspace_members::Model> {
    workspace_members::Entity::find_by_id(id_of(id, "Member")?).one(db).await?.filter(|m| m.workspace_id == s.pid).ok_or_else(|| ApiError::missing("Member"))
}

/// `DELETE /api/crm/team/members/{id}`: a manager removes a member, anybody but the owner may leave.
pub async fn remove(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<()> {
    let m = member(db, s, id).await?;
    if m.user_id != s.user.id {
        s.require_manager()?;
    }
    if m.role == "owner" {
        return Err(ApiError::bad_request("The owner cannot leave the workspace"));
    }
    workspace_members::Entity::delete_by_id(m.id).exec(db).await?;
    Ok(())
}

// --- the support view (the internal admin) ------------------------------------------------------------------------------------------------

const SCOPED_TABLES: [(&str, &str); 13] = [
    ("customers", "Customers"),
    ("orders", "Orders"),
    ("sellers", "Sellers"),
    ("finance_entries", "Finance entries"),
    ("leads", "Leads"),
    ("contacts", "Contacts"),
    ("tasks", "Tasks"),
    ("products", "Products"),
    ("quotes", "Quotes"),
    ("documents", "Documents"),
    ("support_tickets", "Support tickets"),
    ("wiki_articles", "Wiki articles"),
    ("projects", "Projects"),
];

/// `GET /api/crm/admin/organizations`: every organization with its owner and counts (support only).
pub async fn admin_organizations(db: &DatabaseConnection) -> ApiResult<Vec<Value>> {
    let orgs = organizations::Entity::find().order_by_asc(organizations::Column::Id).all(db).await?;
    let mut out = Vec::with_capacity(orgs.len());
    for o in orgs {
        let owner = match o.owner_id {
            Some(id) => users::Entity::find_by_id(id).one(db).await?,
            None => None,
        };
        let workspaces = workspaces::Entity::find().filter(workspaces::Column::OrganizationId.eq(o.id)).all(db).await?;
        let ids: Vec<i64> = workspaces.iter().map(|p| p.id).collect();
        let members = if ids.is_empty() { 0 } else { workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.is_in(ids)).count(db).await? };
        out.push(json!({
            "id": o.id.to_string(), "name": o.name, "created_at": iso(o.created_at),
            "owner": owner.map(|u| json!({ "id": u.pid.to_string(), "name": u.name, "email": u.email })),
            "workspaces": workspaces.len(), "members": members,
        }));
    }
    Ok(out)
}

/// `GET /api/crm/admin/organizations/{id}`: the workspaces of one organization, their members, invitations and record counts (support only).
pub async fn admin_organization(db: &DatabaseConnection, id: &str) -> ApiResult<Value> {
    let o = organizations::Entity::find_by_id(id_of(id, "Organization")?).one(db).await?.ok_or_else(|| ApiError::missing("Organization"))?;
    let owner = match o.owner_id {
        Some(id) => users::Entity::find_by_id(id).one(db).await?,
        None => None,
    };
    let mut list = Vec::new();
    for p in workspaces::Entity::find().filter(workspaces::Column::OrganizationId.eq(o.id)).order_by_asc(workspaces::Column::Id).all(db).await? {
        let mut members = Vec::new();
        for m in workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(p.id)).order_by_asc(workspace_members::Column::Id).all(db).await? {
            if let Some(u) = users::Entity::find_by_id(m.user_id).one(db).await? {
                members.push(json!({ "user_id": u.pid.to_string(), "name": u.name, "email": u.email, "role": m.role, "joined_at": iso(m.created_at) }));
            }
        }
        let invites: Vec<Value> =
            workspace_invites::Entity::find().filter(workspace_invites::Column::WorkspaceId.eq(p.id)).all(db).await?.iter().map(|i| json!({ "email": i.email, "role": i.role, "created_at": iso(i.created_at) })).collect();
        let mut counts = Vec::new();
        for (table, label) in SCOPED_TABLES {
            let row = ConnectionTrait::query_one_raw(
                db,
                sea_orm::Statement::from_sql_and_values(sea_orm::DbBackend::Postgres, format!("SELECT count(*)::bigint AS n FROM {table} WHERE workspace_id = $1"), [p.id.into()]),
            )
            .await?;
            let n: i64 = row.and_then(|r| r.try_get("", "n").ok()).unwrap_or(0);
            counts.push(json!({ "key": table, "label": label, "count": n }));
        }
        list.push(json!({
            "id": p.id.to_string(), "name": p.name, "description": p.description, "currency": p.currency, "created_at": iso(p.created_at),
            "members": members, "invites": invites, "counts": counts,
        }));
    }
    Ok(json!({
        "id": o.id.to_string(), "name": o.name, "created_at": iso(o.created_at),
        "owner": owner.map(|u| json!({ "id": u.pid.to_string(), "name": u.name, "email": u.email })), "workspaces": list,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_workspace_needs_a_name_and_a_known_currency() {
        let input = |n: &str, c: Option<&str>| WorkspaceInput { name: n.into(), description: None, currency: c.map(str::to_string) };
        assert_eq!(check_workspace(input("  Shop ", None)).unwrap(), ("Shop".into(), String::new(), "RUB".into()));
        assert_eq!(check_workspace(input("Shop", Some("usd"))).unwrap().2, "USD");
        assert_eq!(check_workspace(input(" ", None)).unwrap_err().error, "Workspace name is required");
        assert_eq!(check_workspace(input("Shop", Some("XXX"))).unwrap_err().error, "Currency must be one of: RUB, USD, EUR, KZT, BYN");
    }

    #[test]
    fn an_invitation_gives_admin_or_member() {
        assert_eq!(invite_role(None).unwrap(), "member");
        assert_eq!(invite_role(Some(" Admin ".into())).unwrap(), "admin");
        assert_eq!(invite_role(Some("owner".into())).unwrap_err().error, "Role must be one of: admin, member");
    }
}
