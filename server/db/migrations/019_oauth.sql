-- Sign in with Google / Apple (hosted web version). An identity is one provider account (its stable
-- "subject" id) attached to one Orbital user; a person can attach at most one of each provider.
CREATE TABLE oauth_identities (
  provider text NOT NULL CHECK (provider IN ('google', 'apple')),
  subject text NOT NULL CHECK (length(subject) <= 255),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 320),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  PRIMARY KEY (provider, subject)
);
CREATE UNIQUE INDEX oauth_identities_user_provider_idx ON oauth_identities(user_id, provider);

-- A sign-in in progress: created when the person leaves for Google/Apple, used once when they come back,
-- and gone after ten minutes. The browser holds only the random id (hashed here) in a short-lived cookie.
CREATE TABLE oauth_flows (
  id text PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('google', 'apple')),
  state text NOT NULL,
  nonce text NOT NULL,
  verifier text NOT NULL,
  intent text NOT NULL CHECK (intent IN ('signin', 'link', 'reauth')),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  session_id text,
  return_to text NOT NULL DEFAULT '/' CHECK (length(return_to) <= 300),
  expires_at timestamptz NOT NULL
);

-- When this session last proved who it is with Google/Apple: lets people without a password change
-- sensitive things (set a password, delete the account) right after confirming.
ALTER TABLE sessions ADD COLUMN reauth_at timestamptz;
