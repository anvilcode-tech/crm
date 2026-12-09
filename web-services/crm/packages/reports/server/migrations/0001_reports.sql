-- what happened in a workspace per day, counted from the events of all modules
CREATE TABLE report_activity (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  day          date NOT NULL,
  kind         text NOT NULL,
  count        bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, day, kind)
);
