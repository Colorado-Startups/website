-- PII-free hash-only Resend contact slot ledger for legacy newsletter forms
-- (/api/join, /api/subscribe, /api/waitlist) so all Resend Contacts writes
-- share the single D1 950-contact $0 free-tier cap with community_members
-- without storing standalone raw email addresses or mixing legacy rows into
-- community_members (website#543).

CREATE TABLE IF NOT EXISTS resend_contact_slots (
  email_sha256 TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('reserving', 'synced')),
  claim_token TEXT,
  claim_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_resend_contact_slots_status_expires
  ON resend_contact_slots(status, claim_expires_at);
