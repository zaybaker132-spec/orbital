-- Data Flow: each background job records the stages it has really been through, so the Data Flow
-- view shows recorded work only. label is a short human description ("Indexing “Pricing ideas”").
ALTER TABLE jobs ADD COLUMN stages jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE jobs ADD COLUMN label text NOT NULL DEFAULT '' CHECK (length(label) <= 300);
ALTER TABLE jobs ADD COLUMN started_at timestamptz;
ALTER TABLE jobs ADD COLUMN finished_at timestamptz;
CREATE INDEX jobs_workspace_recent_idx ON jobs(workspace_id, created_at DESC);

-- Discoveries: patterns found in the workspace's own knowledge, each with why and the items behind it.
-- fingerprint keeps one discovery per pattern; dismissed ones stay dismissed.
CREATE TABLE discoveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('recurring_topic', 'unexplored_connection', 'resurfaced', 'open_question', 'contradiction', 'follow_up')),
  title text NOT NULL CHECK (length(title) <= 300),
  explanation text NOT NULL DEFAULT '' CHECK (length(explanation) <= 2000),
  refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  fingerprint text NOT NULL CHECK (length(fingerprint) <= 200),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, fingerprint)
);
CREATE INDEX discoveries_workspace_idx ON discoveries(workspace_id, status, updated_at DESC);
