// SaaS isolation (CRM-8) and the client dashboard (CRM-6): a client signs up, gets an organization, creates projects and invites people to a project. Every CRM record
// belongs to exactly one project and is never visible from another. Accounts become customers (with their contacts); orders, sellers and finance entries are new.
// The rows that existed before (one shared workspace) move into the organization "Shared workspace" with the project "Shared", whose members are all the accounts.
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

/// The tables that belong to a project directly (the child tables follow their parent).
const SCOPED: [&str; 13] =
    ["leads", "contacts", "customers", "tasks", "products", "price_books", "quotes", "documents", "support_tickets", "automation_rules", "comments", "notifications", "wiki_articles"];

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        let db = m.get_connection();
        db.execute_unprepared(
            r#"
            CREATE TABLE organizations (
              id         bigserial PRIMARY KEY,
              created_at timestamptz NOT NULL DEFAULT now(),
              name       varchar NOT NULL,
              owner_id   bigint REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE projects (
              id              bigserial PRIMARY KEY,
              created_at      timestamptz NOT NULL DEFAULT now(),
              organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
              name            varchar NOT NULL,
              description     text NOT NULL DEFAULT '',
              currency        varchar(3) NOT NULL DEFAULT 'RUB'
            );
            CREATE INDEX projects_org_idx ON projects (organization_id);

            CREATE TABLE project_members (
              id         bigserial PRIMARY KEY,
              created_at timestamptz NOT NULL DEFAULT now(),
              project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
              user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              role       varchar NOT NULL DEFAULT 'member',
              UNIQUE (project_id, user_id)
            );
            CREATE INDEX project_members_user_idx ON project_members (user_id);

            CREATE TABLE project_invites (
              id          bigserial PRIMARY KEY,
              created_at  timestamptz NOT NULL DEFAULT now(),
              project_id  bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
              email       varchar NOT NULL,
              role        varchar NOT NULL DEFAULT 'member',
              invited_by  bigint REFERENCES users(id) ON DELETE SET NULL,
              UNIQUE (project_id, email)
            );
            CREATE INDEX project_invites_email_idx ON project_invites (lower(email));

            ALTER TABLE accounts RENAME TO customers;
            ALTER TABLE customers ADD COLUMN email varchar NOT NULL DEFAULT '', ADD COLUMN notes text NOT NULL DEFAULT '';
            ALTER TABLE account_contacts RENAME TO customer_contacts;
            ALTER TABLE customer_contacts RENAME COLUMN account_id TO customer_id;

            CREATE TABLE sellers (
              id                 bigserial PRIMARY KEY,
              created_at         timestamptz NOT NULL DEFAULT now(),
              updated_at         timestamptz NOT NULL DEFAULT now(),
              name               varchar NOT NULL,
              email              varchar NOT NULL DEFAULT '',
              phone              varchar NOT NULL DEFAULT '',
              commission_percent double precision NOT NULL DEFAULT 0 CHECK (commission_percent BETWEEN 0 AND 100),
              active             boolean NOT NULL DEFAULT true
            );

            CREATE TABLE orders (
              id          bigserial PRIMARY KEY,
              created_at  timestamptz NOT NULL DEFAULT now(),
              updated_at  timestamptz NOT NULL DEFAULT now(),
              number      varchar NOT NULL,
              customer_id bigint REFERENCES customers(id) ON DELETE SET NULL,
              seller_id   bigint REFERENCES sellers(id) ON DELETE SET NULL,
              status      varchar NOT NULL DEFAULT 'new',
              currency    varchar(3) NOT NULL,
              items       jsonb NOT NULL DEFAULT '[]',
              total_minor bigint NOT NULL DEFAULT 0,
              ordered_on  date NOT NULL DEFAULT CURRENT_DATE,
              notes       text NOT NULL DEFAULT ''
            );

            CREATE TABLE finance_entries (
              id           bigserial PRIMARY KEY,
              created_at   timestamptz NOT NULL DEFAULT now(),
              kind         varchar NOT NULL,
              amount_minor bigint NOT NULL CHECK (amount_minor > 0),
              currency     varchar(3) NOT NULL,
              category     varchar NOT NULL DEFAULT '',
              note         text NOT NULL DEFAULT '',
              occurred_on  date NOT NULL DEFAULT CURRENT_DATE,
              order_id     bigint REFERENCES orders(id) ON DELETE SET NULL
            );
            "#,
        )
        .await?;

        // every scoped table (and the new ones) gets its project; the old rows go to the shared project
        db.execute_unprepared(
            r#"
            INSERT INTO organizations (name, owner_id) VALUES ('Shared workspace', (SELECT id FROM users WHERE role_names ? 'admin' ORDER BY id LIMIT 1));
            INSERT INTO projects (organization_id, name, description) VALUES ((SELECT min(id) FROM organizations), 'Shared', 'The data of the CRM before projects');
            INSERT INTO project_members (project_id, user_id, role)
              SELECT (SELECT min(id) FROM projects), id, CASE WHEN role_names ? 'admin' THEN 'owner' ELSE 'member' END FROM users;
            "#,
        )
        .await?;
        for t in SCOPED.iter().chain(&["sellers", "orders", "finance_entries"]) {
            db.execute_unprepared(&format!(
                "ALTER TABLE {t} ADD COLUMN project_id bigint REFERENCES projects(id) ON DELETE CASCADE;
                 UPDATE {t} SET project_id = (SELECT min(id) FROM projects);
                 ALTER TABLE {t} ALTER COLUMN project_id SET NOT NULL;
                 CREATE INDEX {t}_project_idx ON {t} (project_id);"
            ))
            .await?;
        }
        // numbers are unique inside a project, not across the service
        db.execute_unprepared(
            r#"
            ALTER TABLE quotes DROP CONSTRAINT IF EXISTS quotes_quote_number_key;
            CREATE UNIQUE INDEX quotes_project_number_key ON quotes (project_id, quote_number);
            CREATE UNIQUE INDEX orders_project_number_key ON orders (project_id, number);
            "#,
        )
        .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        let db = m.get_connection();
        db.execute_unprepared("DROP INDEX IF EXISTS quotes_project_number_key; DROP TABLE finance_entries, orders, sellers;").await?;
        for t in SCOPED {
            db.execute_unprepared(&format!("ALTER TABLE {t} DROP COLUMN project_id;")).await?;
        }
        db.execute_unprepared(
            r#"
            ALTER TABLE quotes ADD CONSTRAINT quotes_quote_number_key UNIQUE (quote_number);
            ALTER TABLE customer_contacts RENAME COLUMN customer_id TO account_id;
            ALTER TABLE customer_contacts RENAME TO account_contacts;
            ALTER TABLE customers DROP COLUMN email, DROP COLUMN notes;
            ALTER TABLE customers RENAME TO accounts;
            DROP TABLE project_invites, project_members, projects, organizations;
            "#,
        )
        .await?;
        Ok(())
    }
}
