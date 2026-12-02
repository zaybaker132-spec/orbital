-- School calendars (.ics files and links from Google Classroom/Calendar, Canvas, Moodle, Outlook…):
-- assignments become tasks. external_uid ties a task to its calendar event so re-importing or syncing
-- updates it instead of adding a duplicate; details and link keep the assignment's text and page.
ALTER TABLE tasks ADD COLUMN external_uid text CHECK (external_uid IS NULL OR length(external_uid) <= 300);
ALTER TABLE tasks ADD COLUMN details text CHECK (details IS NULL OR length(details) <= 4000);
ALTER TABLE tasks ADD COLUMN link text CHECK (link IS NULL OR length(link) <= 1000);
CREATE INDEX tasks_external_uid_idx ON tasks(project_id, external_uid) WHERE external_uid IS NOT NULL;

-- Calendar links kept in sync (checked every few hours).
CREATE TABLE calendar_feeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '' CHECK (length(name) <= 120),
  url text NOT NULL CHECK (length(url) <= 2000),
  remind boolean NOT NULL DEFAULT true,
  time_zone text NOT NULL DEFAULT 'UTC' CHECK (length(time_zone) <= 64),
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_feeds_workspace_idx ON calendar_feeds(workspace_id, user_id);
CREATE INDEX calendar_feeds_project_idx ON calendar_feeds(project_id);
