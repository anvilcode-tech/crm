-- The agency: clients, the leads that become clients, the projects of the clients and the six stages of each project.
CREATE TABLE agency_clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  contact_name  text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_clients_workspace_idx ON agency_clients (workspace_id, name);

CREATE TABLE agency_leads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  company       text NOT NULL CHECK (char_length(company) BETWEEN 1 AND 200),
  contact_name  text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  request       text NOT NULL DEFAULT '',
  source        text NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'mail', 'call', 'referral')),
  stage         text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
  value_minor   bigint NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
  owner_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  lost_reason   text NOT NULL DEFAULT '',
  client_id     uuid REFERENCES agency_clients(id) ON DELETE SET NULL,
  closed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_leads_workspace_idx ON agency_leads (workspace_id, stage, created_at DESC);

CREATE TABLE agency_projects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id     uuid NOT NULL REFERENCES agency_clients(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  kind          text NOT NULL DEFAULT 'site' CHECK (kind IN ('site', 'web_app', 'mobile_app')),
  manager_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  budget_minor  bigint NOT NULL DEFAULT 0 CHECK (budget_minor >= 0),
  starts_on     date NOT NULL,
  due_on        date NOT NULL CHECK (due_on >= starts_on),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_projects_workspace_idx ON agency_projects (workspace_id, due_on);
CREATE INDEX agency_projects_client_idx ON agency_projects (client_id);

-- One row per stage and project; `position` keeps the order (1 discovery ... 6 support).
CREATE TABLE agency_project_stages (
  project_id    uuid NOT NULL REFERENCES agency_projects(id) ON DELETE CASCADE,
  stage         text NOT NULL CHECK (stage IN ('discovery', 'design', 'development', 'testing', 'launch', 'support')),
  position      smallint NOT NULL CHECK (position BETWEEN 1 AND 6),
  starts_on     date NOT NULL,
  due_on        date NOT NULL,
  done_at       timestamptz,
  PRIMARY KEY (project_id, stage)
);
