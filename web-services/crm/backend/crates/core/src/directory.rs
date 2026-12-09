//! The core's answer to the SDK extractors.
use std::{collections::HashSet, sync::Arc};

use anvilcrm_sdk::{prelude::*, sqlx::PgPool, Directory};

use crate::admin::{permissions_of, roles_of};

use crate::accounts::{token_hash, IS_ADMIN_SQL};

pub struct CoreDirectory {
    pub db: PgPool,
}

#[async_trait]
impl Directory for CoreDirectory {
    async fn viewer(&self, token: &str) -> ApiResult<Option<Viewer>> {
        // the last request of the session (for the Sessions page of the admin), at most once a minute
        let row: Option<(Uuid, String, String, bool)> = sqlx::query_as(&format!(
            "WITH s AS (UPDATE sessions SET last_active = CASE WHEN last_active < now() - interval '1 minute' THEN now() ELSE last_active END
                        WHERE token_hash = $1 AND expires_at > now() RETURNING user_id)
             SELECT u.id, u.email, u.name, {IS_ADMIN_SQL} FROM s JOIN users u ON u.id = s.user_id"
        ))
        .bind(token_hash(token))
        .fetch_optional(&self.db)
        .await?;
        Ok(row.map(|(id, email, name, is_admin)| Viewer { id, email, name, is_admin }))
    }

    async fn scope(&self, viewer: &Viewer, workspace: Option<Uuid>) -> ApiResult<Scope> {
        let row: Option<(Uuid, String)> = sqlx::query_as(
            "SELECT workspace_id, role FROM workspace_members WHERE user_id = $1 AND ($2::uuid IS NULL OR workspace_id = $2) ORDER BY joined_at, workspace_id LIMIT 1",
        )
        .bind(viewer.id)
        .bind(workspace)
        .fetch_optional(&self.db)
        .await?;
        let Some((workspace_id, role)) = row else {
            return Err(if workspace.is_some() { ApiError::not_found("Workspace") } else { ApiError::conflict("Create a workspace first") });
        };
        let role = Role::parse(&role).ok_or_else(|| ApiError::internal(format!("unknown role {role}")))?;
        let permissions: Vec<String> = sqlx::query_scalar("SELECT permission FROM role_permissions WHERE role = $1").bind(role.as_str()).fetch_all(&self.db).await?;
        Ok(Scope { workspace_id, role, viewer: viewer.clone(), permissions: Arc::new(permissions.into_iter().collect::<HashSet<_>>()) })
    }

    async fn admin(&self, viewer: &Viewer) -> ApiResult<Admin> {
        Ok(Admin {
            viewer: viewer.clone(),
            roles: roles_of(&self.db, viewer.id).await?,
            permissions: Arc::new(permissions_of(&self.db, viewer.id).await?.into_iter().collect()),
        })
    }
}
