// CRM-9: the isolated space of a client (a "project" in m20261202_000001) is renamed to a workspace, so that "project" can later mean a customer's
// deliverable (a site, an app). Only names change: the tables, the `project_id` columns, their indexes and constraints; no row moves.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

/// Every table that carries the column `project_id` (m20261202_000001: the scoped tables, the new ones, members and invitations).
const SCOPED: [&str; 16] = [
    "leads", "contacts", "customers", "tasks", "products", "price_books", "quotes", "documents", "support_tickets", "automation_rules", "comments", "notifications",
    "wiki_articles", "sellers", "orders", "finance_entries",
];

fn renames(up: bool) -> String {
    let (from, to) = if up { ("project", "workspace") } else { ("workspace", "project") };
    let mut sql = format!(
        "ALTER TABLE {from}s RENAME TO {to}s;
         ALTER INDEX {from}s_org_idx RENAME TO {to}s_org_idx;
         ALTER TABLE {from}_members RENAME TO {to}_members;
         ALTER TABLE {to}_members RENAME COLUMN {from}_id TO {to}_id;
         ALTER INDEX {from}_members_user_idx RENAME TO {to}_members_user_idx;
         ALTER TABLE {from}_invites RENAME TO {to}_invites;
         ALTER TABLE {to}_invites RENAME COLUMN {from}_id TO {to}_id;
         ALTER INDEX {from}_invites_email_idx RENAME TO {to}_invites_email_idx;
         ALTER INDEX quotes_{from}_number_key RENAME TO quotes_{to}_number_key;
         ALTER INDEX orders_{from}_number_key RENAME TO orders_{to}_number_key;\n"
    );
    for t in SCOPED {
        sql.push_str(&format!("ALTER TABLE {t} RENAME COLUMN {from}_id TO {to}_id; ALTER INDEX {t}_{from}_idx RENAME TO {t}_{to}_idx;\n"));
    }
    sql
}

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection().execute_unprepared(&renames(true)).await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection().execute_unprepared(&renames(false)).await?;
        Ok(())
    }
}
