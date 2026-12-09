-- The notes of a workspace: short texts, written by a person or by the module itself when an event arrives (source 'event').
CREATE TABLE notes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  author_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  pinned       boolean NOT NULL DEFAULT false,
  source       text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'event')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_workspace_idx ON notes (workspace_id, pinned DESC, created_at DESC);
