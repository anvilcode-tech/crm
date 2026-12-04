// Automation that runs (CRM-3): every change of a lead is an event (a trigger of the database writes it, so the cabinet, an import, a site form and a rule all count), the rules
// answer the events and are logged, and Telegram messages, e-mails and webhook calls wait in `deliveries` until they are sent. Also the settings of the integrations of a workspace.
//
// Two settings of a transaction steer the trigger: `crm.depth` (how many rules led to this change; from 5 on an event is kept as history and starts nothing, so two rules cannot
// call each other for ever) and `crm.quiet` = '1' (an import or the demo data: history only).
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                r#"
                ALTER TABLE leads
                  ADD COLUMN phone  varchar NOT NULL DEFAULT '',
                  ADD COLUMN source varchar NOT NULL DEFAULT '',
                  ADD COLUMN owner  varchar NOT NULL DEFAULT '',
                  ADD COLUMN note   text NOT NULL DEFAULT '';

                ALTER TABLE automation_rules
                  ADD COLUMN trigger_kind varchar NOT NULL DEFAULT 'lead_changed' CHECK (trigger_kind IN ('lead_changed', 'lead_created', 'stage_changed', 'lead_idle')),
                  ADD COLUMN trigger_days integer NOT NULL DEFAULT 0;

                CREATE TABLE crm_events (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  kind         varchar NOT NULL,
                  lead_id      bigint NOT NULL,
                  before       jsonb,
                  after        jsonb NOT NULL,
                  depth        integer NOT NULL DEFAULT 0,
                  processed_at timestamptz
                );
                CREATE INDEX crm_events_waiting_idx ON crm_events (id) WHERE processed_at IS NULL;
                CREATE INDEX crm_events_workspace_idx ON crm_events (workspace_id, lead_id, id);

                CREATE FUNCTION crm_lead_event() RETURNS trigger LANGUAGE plpgsql AS $$
                DECLARE
                  deep integer := coalesce(nullif(current_setting('crm.depth', true), '')::integer, 0);
                  quiet boolean := coalesce(current_setting('crm.quiet', true), '') = '1';
                  what varchar;
                BEGIN
                  IF TG_OP = 'INSERT' THEN
                    what := 'lead.created';
                  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
                    what := 'lead.stage_changed';
                  ELSIF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
                    what := 'lead.updated';
                  ELSE
                    RETURN NULL;
                  END IF;
                  INSERT INTO crm_events (workspace_id, kind, lead_id, before, after, depth, processed_at)
                  VALUES (NEW.workspace_id, what, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW), deep, CASE WHEN quiet OR deep >= 5 THEN now() END);
                  RETURN NULL;
                END $$;
                CREATE TRIGGER crm_lead_event AFTER INSERT OR UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION crm_lead_event();

                CREATE TABLE automation_runs (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  rule_id      bigint NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
                  lead_id      bigint NOT NULL,
                  lead_name    varchar NOT NULL,
                  ok           boolean NOT NULL,
                  detail       varchar NOT NULL DEFAULT ''
                );
                CREATE INDEX automation_runs_rule_idx ON automation_runs (rule_id, lead_id, id);
                CREATE INDEX automation_runs_workspace_idx ON automation_runs (workspace_id, id);

                CREATE TABLE integrations (
                  workspace_id    bigint PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                  form_key        varchar NOT NULL UNIQUE,
                  telegram_token  varchar NOT NULL DEFAULT '',
                  telegram_bot    varchar NOT NULL DEFAULT '',
                  telegram_chat   varchar NOT NULL DEFAULT '',
                  telegram_title  varchar NOT NULL DEFAULT '',
                  telegram_offset bigint NOT NULL DEFAULT 0,
                  telegram_error  varchar NOT NULL DEFAULT '',
                  lang            varchar NOT NULL DEFAULT 'en'
                );
                CREATE UNIQUE INDEX integrations_bot_key ON integrations (telegram_token) WHERE telegram_token <> '';

                CREATE TABLE form_requests (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  source       varchar NOT NULL,
                  name         varchar NOT NULL,
                  result       varchar NOT NULL CHECK (result IN ('new', 'repeated')),
                  lead_id      bigint NOT NULL
                );
                CREATE INDEX form_requests_workspace_idx ON form_requests (workspace_id, id);

                CREATE TABLE webhooks (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  url          varchar NOT NULL,
                  secret       varchar NOT NULL,
                  events       jsonb NOT NULL,
                  enabled      boolean NOT NULL DEFAULT true
                );
                CREATE INDEX webhooks_workspace_idx ON webhooks (workspace_id);

                CREATE TABLE deliveries (
                  id           bigserial PRIMARY KEY,
                  created_at   timestamptz NOT NULL DEFAULT now(),
                  workspace_id bigint NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                  webhook_id   bigint REFERENCES webhooks(id) ON DELETE CASCADE,
                  channel      varchar NOT NULL CHECK (channel IN ('telegram', 'email', 'webhook')),
                  target       varchar NOT NULL,
                  body         jsonb NOT NULL,
                  state        varchar NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sent', 'failed')),
                  attempts     integer NOT NULL DEFAULT 0,
                  next_at      timestamptz NOT NULL DEFAULT now(),
                  error        varchar NOT NULL DEFAULT ''
                );
                CREATE INDEX deliveries_waiting_idx ON deliveries (next_at) WHERE state = 'waiting';
                CREATE INDEX deliveries_workspace_idx ON deliveries (workspace_id, id);
                "#,
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared(
                "DROP TABLE deliveries, webhooks, form_requests, integrations, automation_runs;
                 DROP TRIGGER crm_lead_event ON leads; DROP FUNCTION crm_lead_event(); DROP TABLE crm_events;
                 ALTER TABLE automation_rules DROP COLUMN trigger_kind, DROP COLUMN trigger_days;
                 ALTER TABLE leads DROP COLUMN phone, DROP COLUMN source, DROP COLUMN owner, DROP COLUMN note;",
            )
            .await?;
        Ok(())
    }
}
