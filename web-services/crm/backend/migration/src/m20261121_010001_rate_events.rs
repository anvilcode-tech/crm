// The events the rate limits count (the forgot-password limits of the old service, counted in the database so they hold across instances).
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                CREATE TABLE rate_events (
                  id   bigserial PRIMARY KEY,
                  kind varchar NOT NULL,
                  key  varchar NOT NULL,
                  at   timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX rate_events_kind_key_at_idx ON rate_events (kind, key, at);
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection().execute_unprepared("DROP TABLE rate_events;").await?;
        Ok(())
    }
}
