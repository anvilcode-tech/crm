// The CRM domain: leads, contacts, accounts (and the people of an account), tasks (time entries, reminders), products, price books, quotes, documents, support tickets, automation
// rules and the team hub (comments, notifications, wiki). One shared workspace: no row belongs to a user. Ids are bigserial (the API shows them as strings).
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                CREATE TABLE leads (
                  id                  bigserial PRIMARY KEY,
                  created_at          timestamptz NOT NULL DEFAULT now(),
                  updated_at          timestamptz NOT NULL DEFAULT now(),
                  name                varchar NOT NULL,
                  company             varchar NOT NULL,
                  email               varchar NOT NULL,
                  status              varchar NOT NULL DEFAULT 'New',
                  qualification_score integer NOT NULL DEFAULT 0 CHECK (qualification_score BETWEEN 0 AND 100),
                  outcome_reason      text
                );
                CREATE INDEX leads_status_idx ON leads (status);

                CREATE TABLE contacts (
                  id         bigserial PRIMARY KEY,
                  created_at timestamptz NOT NULL DEFAULT now(),
                  updated_at timestamptz NOT NULL DEFAULT now(),
                  name       varchar NOT NULL,
                  email      varchar NOT NULL,
                  company    varchar NOT NULL DEFAULT '',
                  title      varchar NOT NULL DEFAULT ''
                );
                CREATE INDEX contacts_company_idx ON contacts (lower(company));

                CREATE TABLE accounts (
                  id         bigserial PRIMARY KEY,
                  created_at timestamptz NOT NULL DEFAULT now(),
                  updated_at timestamptz NOT NULL DEFAULT now(),
                  name       varchar NOT NULL,
                  industry   varchar NOT NULL DEFAULT '',
                  website    varchar NOT NULL DEFAULT '',
                  phone      varchar NOT NULL DEFAULT ''
                );

                CREATE TABLE account_contacts (
                  id         bigserial PRIMARY KEY,
                  created_at timestamptz NOT NULL DEFAULT now(),
                  account_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                  name       varchar NOT NULL,
                  email      varchar NOT NULL,
                  title      varchar NOT NULL DEFAULT '',
                  phone      varchar NOT NULL DEFAULT ''
                );
                CREATE INDEX account_contacts_account_idx ON account_contacts (account_id);

                CREATE TABLE tasks (
                  id          bigserial PRIMARY KEY,
                  created_at  timestamptz NOT NULL DEFAULT now(),
                  updated_at  timestamptz NOT NULL DEFAULT now(),
                  title       varchar NOT NULL,
                  description text,
                  due_date    date,
                  priority    varchar NOT NULL,
                  assignee    varchar,
                  status      varchar NOT NULL DEFAULT 'todo'
                );

                CREATE TABLE task_time_entries (
                  id         bigserial PRIMARY KEY,
                  task_id    bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                  started_at bigint NOT NULL,
                  stopped_at bigint
                );
                CREATE INDEX task_time_entries_task_idx ON task_time_entries (task_id, started_at);
                -- one running timer per task
                CREATE UNIQUE INDEX task_time_entries_one_running_key ON task_time_entries (task_id) WHERE stopped_at IS NULL;

                CREATE TABLE task_reminders (
                  id           bigserial PRIMARY KEY,
                  task_id      bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                  message      text NOT NULL,
                  created_at   bigint NOT NULL,
                  dismissed_at bigint
                );
                CREATE INDEX task_reminders_task_idx ON task_reminders (task_id, created_at);

                CREATE TABLE products (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  updated_at   timestamptz NOT NULL DEFAULT now(),
                  name         varchar NOT NULL,
                  sku          varchar NOT NULL,
                  description  text NOT NULL DEFAULT '',
                  price        double precision NOT NULL CHECK (price >= 0),
                  stock_status varchar NOT NULL
                );

                CREATE TABLE price_books (
                  id         bigserial PRIMARY KEY,
                  created_at timestamptz NOT NULL DEFAULT now(),
                  updated_at timestamptz NOT NULL DEFAULT now(),
                  name       varchar NOT NULL,
                  currency   varchar(3) NOT NULL,
                  entries    jsonb NOT NULL DEFAULT '[]',
                  bundles    jsonb NOT NULL DEFAULT '[]'
                );

                CREATE TABLE quotes (
                  id             bigserial PRIMARY KEY,
                  created_at     timestamptz NOT NULL DEFAULT now(),
                  updated_at     timestamptz NOT NULL DEFAULT now(),
                  quote_number   varchar NOT NULL UNIQUE,
                  customer_name  varchar NOT NULL,
                  customer_email varchar NOT NULL,
                  currency       varchar(3) NOT NULL,
                  line_items     jsonb NOT NULL DEFAULT '[]',
                  total_minor    bigint NOT NULL,
                  status         varchar NOT NULL DEFAULT 'Draft',
                  valid_until    varchar,
                  notes          text
                );

                CREATE TABLE documents (
                  id         bigserial PRIMARY KEY,
                  created_at timestamptz NOT NULL DEFAULT now(),
                  updated_at timestamptz NOT NULL DEFAULT now(),
                  quote_id   bigint REFERENCES quotes(id) ON DELETE RESTRICT,
                  title      varchar NOT NULL,
                  content    text NOT NULL,
                  status     varchar NOT NULL DEFAULT 'Draft'
                );
                CREATE INDEX documents_quote_idx ON documents (quote_id);

                CREATE TABLE support_tickets (
                  id          bigserial PRIMARY KEY,
                  created_at  timestamptz NOT NULL DEFAULT now(),
                  updated_at  timestamptz NOT NULL DEFAULT now(),
                  title       varchar NOT NULL,
                  description text NOT NULL,
                  priority    varchar NOT NULL,
                  status      varchar NOT NULL DEFAULT 'open'
                );

                CREATE TABLE automation_rules (
                  id             bigserial PRIMARY KEY,
                  created_at     timestamptz NOT NULL DEFAULT now(),
                  updated_at     timestamptz NOT NULL DEFAULT now(),
                  name           varchar NOT NULL,
                  cond_field     varchar NOT NULL,
                  cond_operator  varchar NOT NULL,
                  cond_value     varchar NOT NULL,
                  action_kind    varchar NOT NULL,
                  action_value   varchar NOT NULL,
                  enabled        boolean NOT NULL DEFAULT false
                );

                CREATE TABLE comments (
                  id          bigserial PRIMARY KEY,
                  entity_type varchar NOT NULL,
                  entity_id   varchar NOT NULL,
                  author_id   varchar NOT NULL,
                  author_name varchar NOT NULL,
                  body        text NOT NULL,
                  mentions    jsonb NOT NULL DEFAULT '[]',
                  created_at  timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX comments_entity_idx ON comments (entity_type, entity_id, created_at);

                CREATE TABLE notifications (
                  id          bigserial PRIMARY KEY,
                  user_id     varchar NOT NULL,
                  actor_id    varchar NOT NULL,
                  actor_name  varchar NOT NULL,
                  kind        varchar NOT NULL DEFAULT 'mention',
                  message     varchar NOT NULL,
                  entity_type varchar NOT NULL,
                  entity_id   varchar NOT NULL,
                  comment_id  bigint NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
                  read        boolean NOT NULL DEFAULT false,
                  created_at  timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

                CREATE TABLE wiki_articles (
                  id          bigserial PRIMARY KEY,
                  title       varchar NOT NULL,
                  summary     varchar NOT NULL,
                  body        text NOT NULL,
                  author_id   varchar NOT NULL,
                  author_name varchar NOT NULL,
                  updated_at  timestamptz NOT NULL DEFAULT now()
                );
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                DROP TABLE wiki_articles, notifications, comments, automation_rules, support_tickets, documents, quotes, price_books, products,
                  task_reminders, task_time_entries, tasks, account_contacts, accounts, contacts, leads;
                "#,
            )
            .await?;
        Ok(())
    }
}
