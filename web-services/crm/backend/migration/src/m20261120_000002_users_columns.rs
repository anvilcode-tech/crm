// The columns of a user that the shared admin and the cabinet need: the settings (the language of the account), the roles by name and the cut-off of old tokens.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                ALTER TABLE users
                  ADD COLUMN IF NOT EXISTS settings           jsonb NOT NULL DEFAULT '{}',
                  ADD COLUMN IF NOT EXISTS role_names         jsonb NOT NULL DEFAULT '["user"]',
                  ADD COLUMN IF NOT EXISTS tokens_valid_after timestamptz;
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection().execute_unprepared("ALTER TABLE users DROP COLUMN settings, DROP COLUMN role_names, DROP COLUMN tokens_valid_after;").await?;
        Ok(())
    }
}
