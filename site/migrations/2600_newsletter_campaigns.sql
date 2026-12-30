-- Option B3 D1-backed Resend /emails/batch newsletter campaign and delivery
-- tracking ledger (Work Board #27 P0). Strictly zero-PII: stores member_id
-- references, SHA-256 hashes of normalized emails, idempotency keys, and Resend
-- email IDs only (never raw email addresses or message bodies).

CREATE TABLE IF NOT EXISTS newsletter_campaigns (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  from_address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'dry_run', 'sending', 'sent', 'paused', 'aborted')),
  dry_run INTEGER NOT NULL DEFAULT 1 CHECK (dry_run IN (0, 1)),
  target_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  skipped_suppressed_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  next_batch_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS newsletter_deliveries (
  campaign_id TEXT NOT NULL REFERENCES newsletter_campaigns(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  email_sha256 TEXT NOT NULL,
  batch_index INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('dry_run', 'dry_run_skipped', 'queued', 'sent', 'failed', 'ambiguous', 'skipped_suppressed', 'bounced', 'complained')),
  resend_email_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_campaign_status
  ON newsletter_deliveries(campaign_id, status);

CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_resend_email_id
  ON newsletter_deliveries(resend_email_id);

CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_email_sha256
  ON newsletter_deliveries(email_sha256);

CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_status_updated
  ON newsletter_deliveries(status, updated_at);

-- Deletion-independent atomic send quota ledger keyed by UTC period
-- ('day:YYYY-MM-DD', 'month:YYYY-MM'). Never cascades on member deletion.
CREATE TABLE IF NOT EXISTS newsletter_send_quota (
  period_key TEXT PRIMARY KEY,
  used_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
