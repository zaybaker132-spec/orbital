-- Enterprise identity: verified email, two-factor sign-in, verified company domains, company single
-- sign-on (OIDC or SAML) and SCIM provisioning. Workspace policies (require two-factor, enforce SSO,
-- legal hold, retention, AI controls) live in workspaces.settings.

-- When this person proved they own their email address. Accounts made with Google or Apple already did.
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
UPDATE users SET email_verified_at = now() WHERE id IN (SELECT user_id FROM oauth_identities);

CREATE TABLE email_verifications (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_verifications_user_idx ON email_verifications(user_id);

-- Two-factor sign-in with an authenticator app (TOTP, RFC 6238). Secrets are encrypted at rest.
-- totp_pending holds a secret being set up until the first code confirms it. totp_last_step stops a
-- code being used twice.
ALTER TABLE users ADD COLUMN totp_secret text;
ALTER TABLE users ADD COLUMN totp_pending text;
ALTER TABLE users ADD COLUMN totp_enabled_at timestamptz;
ALTER TABLE users ADD COLUMN totp_last_step bigint NOT NULL DEFAULT 0;

-- One-time recovery codes for when the authenticator is lost (stored hashed).
CREATE TABLE recovery_codes (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (user_id, code_hash)
);

-- A company's email domain, proven with a DNS TXT record. Once verified, one workspace owns the domain:
-- people with a verified address there can join, and SSO can be required for them.
CREATE TABLE workspace_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  domain text NOT NULL CHECK (length(domain) <= 253),
  token text NOT NULL,
  verified_at timestamptz,
  join_role text NOT NULL DEFAULT 'member' CHECK (join_role IN ('member', 'viewer')),
  auto_join boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, domain)
);
CREATE UNIQUE INDEX workspace_domains_verified_idx ON workspace_domains(domain) WHERE verified_at IS NOT NULL;

-- The company's identity provider for a workspace. Secrets (OIDC client secret) are encrypted.
CREATE TABLE workspace_sso (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  protocol text NOT NULL CHECK (protocol IN ('oidc', 'saml')),
  -- OIDC
  issuer text,
  client_id text,
  client_secret text,
  -- SAML
  idp_entity_id text,
  idp_sso_url text,
  idp_cert text,
  enabled boolean NOT NULL DEFAULT false,
  default_role text NOT NULL DEFAULT 'member' CHECK (default_role IN ('member', 'viewer')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A company sign-in in progress (used once, gone after ten minutes).
CREATE TABLE sso_flows (
  id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  state text NOT NULL,
  nonce text NOT NULL,
  verifier text NOT NULL,
  return_to text NOT NULL DEFAULT '/' CHECK (length(return_to) <= 300),
  expires_at timestamptz NOT NULL
);

-- SCIM 2.0 bearer tokens: the identity provider uses one to add and remove the workspace's people.
CREATE TABLE scim_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  prefix text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Who was added by SCIM (and its external id), so the identity provider can find and remove them.
CREATE TABLE scim_users (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  external_id text,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

-- Department workspaces: a company workspace can contain workspaces for groups (Finance, Sales). Each
-- keeps its own members and data; the company's admins see and manage them, and its policies apply.
ALTER TABLE workspaces ADD COLUMN parent_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;
CREATE INDEX workspaces_parent_idx ON workspaces(parent_id);
