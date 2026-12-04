// Projects and their roadmaps: a project is a product the team makes (a site, an app), for a customer or its own. Its roadmap is the list of its features, in groups, with the
// state of each on the web and in the phone app, how it is tested and how far it is released. The table `projects` of m20261202_000001 was renamed to `workspaces`
// (m20261202_000002), so the name is free.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                CREATE TABLE projects (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  updated_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  customer_id  bigint REFERENCES customers(id) ON DELETE SET NULL,
                  name         varchar NOT NULL,
                  website      varchar NOT NULL DEFAULT '',
                  description  text NOT NULL DEFAULT '',
                  next_steps   jsonb NOT NULL DEFAULT '[]'
                );
                CREATE INDEX roadmap_projects_workspace_idx ON projects (workspace_id);

                CREATE TABLE project_features (
                  id            bigserial PRIMARY KEY,
                  created_at    timestamptz NOT NULL DEFAULT now(),
                  workspace_id  bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  project_id    bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                  position      integer NOT NULL DEFAULT 0,
                  group_name    varchar NOT NULL,
                  name          varchar NOT NULL,
                  description   text NOT NULL DEFAULT '',
                  web           varchar NOT NULL DEFAULT 'missing' CHECK (web IN ('done', 'partial', 'missing', 'na')),
                  phone         varchar NOT NULL DEFAULT 'na' CHECK (phone IN ('done', 'partial', 'missing', 'na')),
                  web_release   varchar NOT NULL DEFAULT 'none' CHECK (web_release IN ('none', 'local', 'staging', 'production')),
                  phone_release varchar NOT NULL DEFAULT 'none' CHECK (phone_release IN ('none', 'local', 'staging', 'production')),
                  tests         varchar NOT NULL DEFAULT 'none' CHECK (tests IN ('e2e', 'api', 'demo', 'none')),
                  rerun         boolean NOT NULL DEFAULT false,
                  missing       jsonb NOT NULL DEFAULT '[]',
                  tasks         jsonb NOT NULL DEFAULT '[]',
                  test_files    jsonb NOT NULL DEFAULT '[]'
                );
                CREATE INDEX project_features_project_idx ON project_features (project_id, position);
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection().execute_unprepared("DROP TABLE project_features, projects;").await?;
        Ok(())
    }
}
