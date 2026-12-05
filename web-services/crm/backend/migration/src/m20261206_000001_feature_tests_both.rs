// The tests of a feature are done when it has an e2e test AND an API test: the value `both`. Until now a feature had only its best test, so `e2e` says nothing about the API:
// those rows stay as they are and count as not done until somebody says that the API test is there.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                ALTER TABLE project_features DROP CONSTRAINT project_features_tests_check;
                ALTER TABLE project_features ADD CONSTRAINT project_features_tests_check CHECK (tests IN ('both', 'e2e', 'api', 'demo', 'none'));
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                UPDATE project_features SET tests = 'e2e' WHERE tests = 'both';
                ALTER TABLE project_features DROP CONSTRAINT project_features_tests_check;
                ALTER TABLE project_features ADD CONSTRAINT project_features_tests_check CHECK (tests IN ('e2e', 'api', 'demo', 'none'));
                "#,
            )
            .await?;
        Ok(())
    }
}
