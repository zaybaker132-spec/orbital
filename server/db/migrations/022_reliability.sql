-- Server errors, kept 30 days for whoever runs Orbital to see what failed and when. Only the shape of the
-- request is kept (method, path with ids replaced, status), never bodies or query strings.
CREATE TABLE error_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  request_id text,
  method text NOT NULL,
  path text NOT NULL,
  status int NOT NULL,
  code text,
  message text NOT NULL DEFAULT '',
  user_id uuid,
  workspace_id uuid
);
CREATE INDEX error_log_created_idx ON error_log(created_at DESC);
CREATE INDEX error_log_workspace_idx ON error_log(workspace_id, created_at DESC);
