-- External OAuth 2.0 / OIDC sign-in identities for community member accounts.
-- Never stores provider access tokens, refresh tokens, or client secrets.
-- Strictly separate from founders_waitlist (Founders Guild remains untouched).

CREATE TABLE IF NOT EXISTS member_oauth_identities (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_subject TEXT NOT NULL,
  provider_username TEXT,
  provider_email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  ai_client_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT,
  UNIQUE (provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS idx_member_oauth_member_id
  ON member_oauth_identities(member_id);
