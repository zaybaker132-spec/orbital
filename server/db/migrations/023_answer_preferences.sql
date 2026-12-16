-- How each person likes answers, learned from what they had to ask for next ("how do I cite that?")
-- or what they said outright ("always…"). Belongs to the person, not the workspace, and is
-- added to the chat's instructions on every answer. People can see, edit, turn off and delete each one.
CREATE TABLE answer_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rule text NOT NULL,
  topic text NOT NULL DEFAULT '',
  example text NOT NULL DEFAULT '',
  origin text NOT NULL DEFAULT 'learned' CHECK (origin IN ('learned', 'stated', 'added')),
  times_seen int NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  conversation_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX answer_preferences_user_idx ON answer_preferences(user_id, active, times_seen DESC);
