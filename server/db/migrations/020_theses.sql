-- Theses: a written assessment of something (the whole workspace, a project, a document or a topic):
-- what's good, what's bad and what needs work. Orbital can write one from the workspace's own
-- knowledge (origin 'ai'), or the person writes their own (origin 'user') and Orbital reviews it.
--
-- points: [{ id, kind: good|bad|work, text, detail, evidence: [{type,id,title}], status: open|done|dismissed,
--            origin: ai|user, review?: { verdict: supported|questionable|unsupported, note } }]
-- history: earlier versions, newest last: [{ at, statement, counts: {good,bad,work}, fixed: [text] }]
CREATE TABLE theses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  subject_type text NOT NULL CHECK (subject_type IN ('workspace', 'project', 'document', 'topic')),
  subject_id uuid,
  subject_label text NOT NULL DEFAULT '' CHECK (length(subject_label) <= 300),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  statement text NOT NULL DEFAULT '' CHECK (length(statement) <= 4000),
  origin text NOT NULL CHECK (origin IN ('ai', 'basic', 'user')),
  points jsonb NOT NULL DEFAULT '[]'::jsonb,
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  review_note text NOT NULL DEFAULT '' CHECK (length(review_note) <= 4000),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX theses_workspace_idx ON theses(workspace_id, updated_at DESC);
CREATE INDEX theses_subject_idx ON theses(workspace_id, subject_type, subject_id);
