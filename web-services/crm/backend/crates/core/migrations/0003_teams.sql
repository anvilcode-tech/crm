-- Teams and positions of a workspace. A position is the job of a member in the workspace (designer, QA engineer, cashier): one per member, the list
-- is the workspace's own. A team groups members (a member may be in several teams) and may have a lead.
CREATE TABLE workspace_positions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  sort          integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspace_positions_name_idx ON workspace_positions (workspace_id, lower(name));

ALTER TABLE workspace_members ADD COLUMN position_id uuid REFERENCES workspace_positions(id) ON DELETE SET NULL;

CREATE TABLE workspace_teams (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description   text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  lead_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspace_teams_name_idx ON workspace_teams (workspace_id, lower(name));

CREATE TABLE workspace_team_members (
  team_id    uuid NOT NULL REFERENCES workspace_teams(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX workspace_team_members_user_idx ON workspace_team_members (user_id);
