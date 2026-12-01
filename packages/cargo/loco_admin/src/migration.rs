//! The tables of the admin, as one migration the service registers in its `Migrator` (`Box::new(loco_admin::AdminMigration)`):
//!
//! * `users.role_names` (jsonb, the names of the roles a person carries; `["user"]` by default) and `users.tokens_valid_after`, added when the service has not got them
//! * `admin_roles`, `admin_permissions`, `admin_role_permissions` with the default roles (`admin`, `moderator`, `user`) and the permission catalog
//! * `admin_sessions` (the sessions of the admin login), `admin_tasks` (the queue of the system tasks)
use crate::catalog;
use sea_orm_migration::prelude::*;

pub struct AdminMigration;

impl MigrationName for AdminMigration {
    fn name(&self) -> &str {
        "m20261121_000010_admin_core"
    }
}

const TABLES: &str = r#"
ALTER TABLE users ADD COLUMN IF NOT EXISTS role_names jsonb NOT NULL DEFAULT '["user"]';
ALTER TABLE users ADD COLUMN IF NOT EXISTS tokens_valid_after timestamptz;

CREATE TABLE admin_roles (
  id         bigserial PRIMARY KEY,
  name       varchar NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_permissions (
  id         bigserial PRIMARY KEY,
  name       varchar NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_role_permissions (
  role_id       bigint NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  permission_id bigint NOT NULL REFERENCES admin_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE admin_sessions (
  id          uuid PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device      varchar NOT NULL DEFAULT '',
  ip          varchar NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_active timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX admin_sessions_user_idx ON admin_sessions (user_id);
CREATE TABLE admin_tasks (
  id           uuid PRIMARY KEY,
  name         varchar NOT NULL,
  description  text NOT NULL DEFAULT '',
  handler      varchar NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}',
  steps        jsonb NOT NULL DEFAULT '[]',
  progress     double precision NOT NULL DEFAULT 0,
  status       varchar NOT NULL DEFAULT 'pending',
  schedule     jsonb,
  next_run_at  timestamptz,
  started_at   timestamptz,
  completed_at timestamptz,
  error        text,
  runs         integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_tasks_due_idx ON admin_tasks (next_run_at) WHERE next_run_at IS NOT NULL;

INSERT INTO admin_roles (name) VALUES ('admin'), ('moderator'), ('user');
"#;

#[async_trait::async_trait]
impl MigrationTrait for AdminMigration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        let db = m.get_connection();
        db.execute_unprepared(TABLES).await?;
        // the permission catalog: every one goes to `admin`, the default grants to their roles
        for name in catalog::builtin_permissions() {
            db.execute_unprepared(&format!("INSERT INTO admin_permissions (name) VALUES ('{name}') ON CONFLICT DO NOTHING")).await?;
        }
        db.execute_unprepared("INSERT INTO admin_role_permissions (role_id, permission_id) SELECT r.id, p.id FROM admin_roles r, admin_permissions p WHERE r.name = 'admin'").await?;
        for (role, names) in catalog::default_grants() {
            for name in names {
                db.execute_unprepared(&format!("INSERT INTO admin_role_permissions (role_id, permission_id) SELECT r.id, p.id FROM admin_roles r, admin_permissions p WHERE r.name = '{role}' AND p.name = '{name}' ON CONFLICT DO NOTHING")).await?;
            }
        }
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared("DROP TABLE IF EXISTS admin_tasks, admin_sessions, admin_role_permissions, admin_permissions, admin_roles")
            .await?;
        Ok(())
    }
}
