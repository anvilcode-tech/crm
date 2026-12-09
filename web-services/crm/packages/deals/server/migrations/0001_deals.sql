-- Deals: the open stages of a workspace (its pipeline, in order) and the deals. A deal is open in one stage, or closed as won or lost.
-- Foreign keys only to the core: workspaces, users, and the core's people and companies (the star rule of docs/modules.md).
CREATE TABLE deal_stages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  position      smallint NOT NULL,
  -- the chance to win a deal in this stage, in percent: the weighted value of the pipeline
  probability   smallint NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_stages_workspace_idx ON deal_stages (workspace_id, position);

CREATE TABLE deals (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title         text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  company_id    uuid REFERENCES contacts_companies(id) ON DELETE SET NULL,
  person_id     uuid REFERENCES contacts(id) ON DELETE SET NULL,
  -- the stage while open; kept when the deal is closed (where it was won or lost)
  stage_id      uuid REFERENCES deal_stages(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost')),
  value_minor   bigint NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
  source        text NOT NULL DEFAULT '' CHECK (char_length(source) <= 60),
  owner_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  expected_on   date,
  note          text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  lost_reason   text NOT NULL DEFAULT '' CHECK (char_length(lost_reason) <= 500),
  closed_at     timestamptz,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deals_workspace_idx ON deals (workspace_id, status, created_at DESC);
CREATE INDEX deals_company_idx ON deals (company_id);
CREATE INDEX deals_person_idx ON deals (person_id);
