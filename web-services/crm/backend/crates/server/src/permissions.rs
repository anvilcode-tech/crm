//! The permissions of the modules go into the database at every start. A new permission gets its default roles once; what the roles have after that is
//! kept (an installation may change it). A permission whose module left the build stays, unused. The admin permissions of the modules are written by the core
//! (`anvilcrm_core::admin::sync_builtin`); here they are only checked.
use std::sync::Arc;

use anvilcrm_sdk::{parse_admin_permission, Module};
use anyhow::bail;
use sqlx::PgPool;

pub fn check(modules: &[Arc<dyn Module>]) -> anyhow::Result<()> {
    let mut kinds = std::collections::HashSet::new();
    for m in modules {
        let prefix = format!("{}.", m.id());
        for k in m.record_kinds() {
            if !k.kind.starts_with(&prefix) || k.kind.len() == prefix.len() {
                bail!("record kind {:?} of module {:?} must start with {prefix:?}", k.kind, m.id());
            }
            if !kinds.insert(k.kind) {
                bail!("record kind {:?} is declared twice", k.kind);
            }
            if !k.route.contains("{id}") {
                bail!("the route of record kind {:?} must contain {{id}}", k.kind);
            }
        }
        for p in m.permissions() {
            if !p.code.starts_with(&prefix) || p.code.len() == prefix.len() {
                bail!("permission {:?} of module {:?} must start with {prefix:?}", p.code, m.id());
            }
        }
        for name in m.admin_permissions() {
            match parse_admin_permission(name) {
                Some((module, _, _)) if module == m.id() => {}
                _ => bail!("admin permission {name:?} of module {:?} must be `{}.<model>.<action>` (lower-case letters, digits and dashes)", m.id(), m.id()),
            }
        }
    }
    Ok(())
}

pub async fn sync(db: &PgPool, modules: &[Arc<dyn Module>]) -> anyhow::Result<()> {
    for m in modules {
        for p in m.permissions() {
            let created: bool = sqlx::query_scalar(
                "INSERT INTO permissions (code, module, label) VALUES ($1, $2, $3)
                 ON CONFLICT (code) DO UPDATE SET module = EXCLUDED.module, label = EXCLUDED.label
                 RETURNING (xmax = 0)",
            )
            .bind(p.code)
            .bind(m.id())
            .bind(p.label)
            .fetch_one(db)
            .await?;
            if created {
                for role in p.default_roles {
                    sqlx::query("INSERT INTO role_permissions (role, permission) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(role.as_str()).bind(p.code).execute(db).await?;
                }
            }
        }
    }
    Ok(())
}
