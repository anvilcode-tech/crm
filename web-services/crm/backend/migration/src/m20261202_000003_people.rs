// CRM-10 (people): the team of a workspace gets departments and positions, and every member a position, a monthly salary and the hours of a month
// (the cost of an hour = salary / hours). A department and a position belong to one workspace; deleting a department deletes its positions,
// deleting a position leaves its members without one. Money is kept in minor units, as everywhere in the CRM.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                CREATE TABLE departments (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  name         varchar NOT NULL
                );
                CREATE UNIQUE INDEX departments_workspace_name_key ON departments (workspace_id, lower(name));

                CREATE TABLE positions (
                  id                   bigserial PRIMARY KEY,
                  created_at           timestamptz NOT NULL DEFAULT now(),
                  workspace_id         bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  department_id        bigint NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
                  name                 varchar NOT NULL,
                  default_salary_minor bigint NOT NULL DEFAULT 0 CHECK (default_salary_minor >= 0)
                );
                CREATE UNIQUE INDEX positions_department_name_key ON positions (department_id, lower(name));
                CREATE INDEX positions_workspace_idx ON positions (workspace_id);

                ALTER TABLE workspace_members
                  ADD COLUMN position_id     bigint REFERENCES positions(id) ON DELETE SET NULL,
                  ADD COLUMN salary_minor    bigint NOT NULL DEFAULT 0 CHECK (salary_minor >= 0),
                  ADD COLUMN hours_per_month integer NOT NULL DEFAULT 165 CHECK (hours_per_month BETWEEN 1 AND 744);
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared("ALTER TABLE workspace_members DROP COLUMN position_id, DROP COLUMN salary_minor, DROP COLUMN hours_per_month; DROP TABLE positions, departments;")
            .await?;
        Ok(())
    }
}
