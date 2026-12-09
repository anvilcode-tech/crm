//! Teams and positions of a workspace (at `/api/workspace/...`). A position is the job of a member (one per member, the workspace keeps its own list);
//! a team groups members and may have a lead. Every module may read them (`GET /api/workspace/teams`, the `position` of `GET /api/workspace/members`)
//! without depending on anything but the core.
use anvilcrm_sdk::prelude::*;
use serde::{Deserialize, Serialize};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/workspace/positions", get(positions).post(create_position))
        .route("/workspace/positions/{id}", put(update_position).delete(delete_position))
        .route("/workspace/members/{user_id}/position", put(set_member_position))
        .route("/workspace/teams", get(teams).post(create_team))
        .route("/workspace/teams/{id}", put(update_team).delete(delete_team))
        .route("/workspace/teams/{id}/members/{user_id}", put(add_team_member).delete(remove_team_member))
}

fn check_name(v: &str, what: &str) -> ApiResult<String> {
    let v = v.trim();
    if v.is_empty() || v.chars().count() > 80 {
        return Err(ApiError::bad_request(format!("{what} is 1 to 80 characters")));
    }
    Ok(v.to_owned())
}

async fn ensure_member(db: &sqlx::PgPool, workspace_id: Uuid, user: Uuid) -> ApiResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2)")
        .bind(workspace_id)
        .bind(user)
        .fetch_one(db)
        .await?;
    if ok { Ok(()) } else { Err(ApiError::bad_request("The person is not a member of this workspace")) }
}

// --- positions ---------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct Position {
    id: Uuid,
    name: String,
    sort: i32,
    members: i64,
}

async fn positions(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Position>>> {
    s.require("core.members.view")?;
    Ok(Json(
        sqlx::query_as(
            "SELECT p.id, p.name, p.sort, (SELECT count(*) FROM workspace_members m WHERE m.workspace_id = p.workspace_id AND m.position_id = p.id) AS members
               FROM workspace_positions p WHERE p.workspace_id = $1 ORDER BY p.sort, lower(p.name)",
        )
        .bind(s.workspace_id)
        .fetch_all(&state.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct PositionInput {
    name: String,
    #[serde(default)]
    sort: Option<i32>,
}

async fn name_taken(db: &sqlx::PgPool, table: &str, workspace_id: Uuid, name: &str, except: Option<Uuid>) -> ApiResult<bool> {
    let sql = format!("SELECT EXISTS (SELECT 1 FROM {table} WHERE workspace_id = $1 AND lower(name) = lower($2) AND ($3::uuid IS NULL OR id <> $3))");
    Ok(sqlx::query_scalar(&sql).bind(workspace_id).bind(name).bind(except).fetch_one(db).await?)
}

async fn create_position(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<PositionInput>) -> ApiResult<Response> {
    s.require("core.teams.manage")?;
    let name = check_name(&b.name, "A position")?;
    if name_taken(&state.db, "workspace_positions", s.workspace_id, &name, None).await? {
        return Err(ApiError::conflict("There is already a position with this name"));
    }
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO workspace_positions (workspace_id, name, sort) VALUES ($1, $2, COALESCE($3, (SELECT COALESCE(max(sort), 0) + 1 FROM workspace_positions WHERE workspace_id = $1))) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(&name)
    .bind(b.sort)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "name": name }))).into_response())
}

async fn update_position(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<PositionInput>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    let name = check_name(&b.name, "A position")?;
    if name_taken(&state.db, "workspace_positions", s.workspace_id, &name, Some(id)).await? {
        return Err(ApiError::conflict("There is already a position with this name"));
    }
    let done = sqlx::query("UPDATE workspace_positions SET name = $3, sort = COALESCE($4, sort) WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(s.workspace_id)
        .bind(&name)
        .bind(b.sort)
        .execute(&state.db)
        .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Position"));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Deletes a position; its members keep their place in the workspace and the teams, without a position.
async fn delete_position(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    let done = sqlx::query("DELETE FROM workspace_positions WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).execute(&state.db).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Position"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct MemberPositionInput {
    position_id: Option<Uuid>,
}

async fn set_member_position(State(state): State<AppState>, s: Scope, Path(user_id): Path<Uuid>, ApiJson(b): ApiJson<MemberPositionInput>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    if let Some(p) = b.position_id {
        let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_positions WHERE id = $1 AND workspace_id = $2)").bind(p).bind(s.workspace_id).fetch_one(&state.db).await?;
        if !ok {
            return Err(ApiError::not_found("Position"));
        }
    }
    let done = sqlx::query("UPDATE workspace_members SET position_id = $3 WHERE workspace_id = $1 AND user_id = $2")
        .bind(s.workspace_id)
        .bind(user_id)
        .bind(b.position_id)
        .execute(&state.db)
        .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Member"));
    }
    Ok(StatusCode::NO_CONTENT)
}

// --- teams -------------------------------------------------------------------------------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
struct TeamMember {
    user_id: Uuid,
    name: String,
    email: String,
    position_id: Option<Uuid>,
    position: Option<String>,
}

#[derive(Serialize, sqlx::FromRow)]
struct TeamRow {
    id: Uuid,
    name: String,
    description: String,
    lead_id: Option<Uuid>,
    lead: Option<String>,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct Team {
    #[serde(flatten)]
    team: TeamRow,
    members: Vec<TeamMember>,
}

/// Every team of the workspace with its members and their positions, the lead first, then by position and name.
async fn teams(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Vec<Team>>> {
    s.require("core.members.view")?;
    let rows: Vec<TeamRow> = sqlx::query_as(
        "SELECT t.id, t.name, t.description, t.lead_id, u.name AS lead, t.created_at FROM workspace_teams t LEFT JOIN users u ON u.id = t.lead_id
          WHERE t.workspace_id = $1 ORDER BY lower(t.name)",
    )
    .bind(s.workspace_id)
    .fetch_all(&state.db)
    .await?;
    let members: Vec<(Uuid, TeamMember)> = sqlx::query_as::<_, (Uuid, Uuid, String, String, Option<Uuid>, Option<String>)>(
        "SELECT tm.team_id, u.id, u.name, u.email, m.position_id, p.name
           FROM workspace_team_members tm JOIN workspace_teams t ON t.id = tm.team_id JOIN users u ON u.id = tm.user_id
           JOIN workspace_members m ON m.workspace_id = t.workspace_id AND m.user_id = tm.user_id
           LEFT JOIN workspace_positions p ON p.id = m.position_id
          WHERE t.workspace_id = $1 ORDER BY (tm.user_id = t.lead_id) DESC, p.sort NULLS LAST, lower(u.name)",
    )
    .bind(s.workspace_id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|(team, user_id, name, email, position_id, position)| (team, TeamMember { user_id, name, email, position_id, position }))
    .collect();
    let mut by_team: std::collections::HashMap<Uuid, Vec<TeamMember>> = std::collections::HashMap::new();
    for (team, m) in members {
        by_team.entry(team).or_default().push(m);
    }
    Ok(Json(rows.into_iter().map(|t| Team { members: by_team.remove(&t.id).unwrap_or_default(), team: t }).collect()))
}

#[derive(Deserialize)]
struct TeamInput {
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    lead_id: Option<Uuid>,
}

fn check_description(v: &str) -> ApiResult<String> {
    if v.chars().count() > 500 {
        return Err(ApiError::bad_request("A description is at most 500 characters"));
    }
    Ok(v.trim().to_owned())
}

/// A new team; its lead (if any) is its first member.
async fn create_team(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<TeamInput>) -> ApiResult<Response> {
    s.require("core.teams.manage")?;
    let name = check_name(&b.name, "A team name")?;
    let description = check_description(&b.description)?;
    if name_taken(&state.db, "workspace_teams", s.workspace_id, &name, None).await? {
        return Err(ApiError::conflict("There is already a team with this name"));
    }
    if let Some(l) = b.lead_id {
        ensure_member(&state.db, s.workspace_id, l).await?;
    }
    let mut tx = state.db.begin().await?;
    let id = insert_team(&mut tx, s.workspace_id, &name, &description, b.lead_id, &[]).await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "core.team.created", json!({ "id": id, "name": name })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "name": name }))).into_response())
}

async fn update_team(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<TeamInput>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    let name = check_name(&b.name, "A team name")?;
    let description = check_description(&b.description)?;
    if name_taken(&state.db, "workspace_teams", s.workspace_id, &name, Some(id)).await? {
        return Err(ApiError::conflict("There is already a team with this name"));
    }
    if let Some(l) = b.lead_id {
        ensure_member(&state.db, s.workspace_id, l).await?;
    }
    let mut tx = state.db.begin().await?;
    let done = sqlx::query("UPDATE workspace_teams SET name = $3, description = $4, lead_id = $5 WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(s.workspace_id)
        .bind(&name)
        .bind(&description)
        .bind(b.lead_id)
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Team"));
    }
    if let Some(l) = b.lead_id {
        sqlx::query("INSERT INTO workspace_team_members (team_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(id).bind(l).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_team(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    let mut tx = state.db.begin().await?;
    let done = sqlx::query("DELETE FROM workspace_teams WHERE id = $1 AND workspace_id = $2").bind(id).bind(s.workspace_id).execute(&mut *tx).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::not_found("Team"));
    }
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "core.team.deleted", json!({ "id": id })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn team_exists(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_teams WHERE id = $1 AND workspace_id = $2)").bind(id).bind(workspace_id).fetch_one(db).await?;
    if ok { Ok(()) } else { Err(ApiError::not_found("Team")) }
}

async fn add_team_member(State(state): State<AppState>, s: Scope, Path((id, user_id)): Path<(Uuid, Uuid)>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    team_exists(&state.db, s.workspace_id, id).await?;
    ensure_member(&state.db, s.workspace_id, user_id).await?;
    let mut tx = state.db.begin().await?;
    let added = sqlx::query("INSERT INTO workspace_team_members (team_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(id).bind(user_id).execute(&mut *tx).await?;
    if added.rows_affected() > 0 {
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "core.team.member_added", json!({ "team_id": id, "user_id": user_id })).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Takes a member out of a team; a lead who leaves stops being the lead.
async fn remove_team_member(State(state): State<AppState>, s: Scope, Path((id, user_id)): Path<(Uuid, Uuid)>) -> ApiResult<StatusCode> {
    s.require("core.teams.manage")?;
    team_exists(&state.db, s.workspace_id, id).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM workspace_team_members WHERE team_id = $1 AND user_id = $2").bind(id).bind(user_id).execute(&mut *tx).await?;
    sqlx::query("UPDATE workspace_teams SET lead_id = NULL WHERE id = $1 AND lead_id = $2").bind(id).bind(user_id).execute(&mut *tx).await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "core.team.member_removed", json!({ "team_id": id, "user_id": user_id })).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// When a member leaves the workspace they leave its teams too (and stop leading them). Called by the removal of a member, in its transaction.
pub(crate) async fn forget_member(tx: &mut sqlx::PgConnection, workspace_id: Uuid, user_id: Uuid) -> ApiResult<()> {
    sqlx::query("DELETE FROM workspace_team_members tm USING workspace_teams t WHERE t.id = tm.team_id AND t.workspace_id = $1 AND tm.user_id = $2")
        .bind(workspace_id)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE workspace_teams SET lead_id = NULL WHERE workspace_id = $1 AND lead_id = $2").bind(workspace_id).bind(user_id).execute(&mut *tx).await?;
    Ok(())
}

// --- for seeds (the lab's example workspaces, the solutions later) -----------------------------------------------------------------------------------------

/// Makes the positions that are missing, in this order, and returns the id of every one of `names`.
pub async fn ensure_positions(tx: &mut sqlx::PgConnection, workspace_id: Uuid, names: &[&str]) -> ApiResult<Vec<Uuid>> {
    let mut ids = Vec::with_capacity(names.len());
    for (n, name) in names.iter().enumerate() {
        let existing: Option<Uuid> =
            sqlx::query_scalar("SELECT id FROM workspace_positions WHERE workspace_id = $1 AND lower(name) = lower($2)").bind(workspace_id).bind(name).fetch_optional(&mut *tx).await?;
        let id = match existing {
            Some(id) => id,
            None => sqlx::query_scalar("INSERT INTO workspace_positions (workspace_id, name, sort) VALUES ($1, $2, $3) RETURNING id")
                .bind(workspace_id)
                .bind(name)
                .bind(i32::try_from(n + 1).unwrap_or(i32::MAX))
                .fetch_one(&mut *tx)
                .await?,
        };
        ids.push(id);
    }
    Ok(ids)
}

/// Gives a member of the workspace a position.
pub async fn set_position(tx: &mut sqlx::PgConnection, workspace_id: Uuid, user_id: Uuid, position_id: Option<Uuid>) -> ApiResult<()> {
    sqlx::query("UPDATE workspace_members SET position_id = $3 WHERE workspace_id = $1 AND user_id = $2").bind(workspace_id).bind(user_id).bind(position_id).execute(&mut *tx).await?;
    Ok(())
}

/// A team with its lead and members (the lead is a member too). The caller checks that they are members of the workspace.
pub async fn insert_team(tx: &mut sqlx::PgConnection, workspace_id: Uuid, name: &str, description: &str, lead_id: Option<Uuid>, members: &[Uuid]) -> ApiResult<Uuid> {
    let id: Uuid = sqlx::query_scalar("INSERT INTO workspace_teams (workspace_id, name, description, lead_id) VALUES ($1, $2, $3, $4) RETURNING id")
        .bind(workspace_id)
        .bind(name)
        .bind(description)
        .bind(lead_id)
        .fetch_one(&mut *tx)
        .await?;
    for user in lead_id.iter().chain(members) {
        sqlx::query("INSERT INTO workspace_team_members (team_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(id).bind(user).execute(&mut *tx).await?;
    }
    Ok(id)
}
