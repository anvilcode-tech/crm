-- Tasks of a workspace. A task may point at a record of another module by a loose link (`link_kind` like `agency.project`, `link_id`, `link_label`):
-- no foreign key, so the tasks module needs no other module, and a link to a deleted record just stays as text.
CREATE TABLE tasks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title         text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  description   text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  status        text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  priority      text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  assignee_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  due_on        date,
  link_kind     text NOT NULL DEFAULT '' CHECK (char_length(link_kind) <= 60),
  link_id       uuid,
  link_label    text NOT NULL DEFAULT '' CHECK (char_length(link_label) <= 200),
  source        text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'event')),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  done_at       timestamptz
);
CREATE INDEX tasks_workspace_idx ON tasks (workspace_id, status, due_on);
CREATE INDEX tasks_assignee_idx ON tasks (workspace_id, assignee_id) WHERE status <> 'done';
CREATE INDEX tasks_link_idx ON tasks (workspace_id, link_kind, link_id);
