-- Adopt CFG-12 Resend capacity ledger and Unicode-normalized email lookup
-- schema (Colorado-Startups/website#662, cloudflare-free-tier-guard#52).
-- Applies RESEND_CONTACT_SLOTS_LEDGER_ALTER_SQL and
-- RESEND_MEMBER_EMAIL_NORMALIZED_ALTER_SQL, then backfills pure-ASCII
-- community_members.email_normalized values in SQL.

ALTER TABLE resend_contact_slots ADD COLUMN member_id TEXT;

CREATE INDEX IF NOT EXISTS idx_resend_contact_slots_member_id
  ON resend_contact_slots(member_id);

ALTER TABLE community_members ADD COLUMN email_normalized TEXT;

CREATE INDEX IF NOT EXISTS idx_community_members_email_normalized
  ON community_members(email_normalized);

CREATE TRIGGER IF NOT EXISTS trg_community_members_email_changed
AFTER UPDATE OF email ON community_members
WHEN NEW.email IS NOT OLD.email AND NEW.email_normalized IS OLD.email_normalized
BEGIN
  UPDATE community_members
  SET email_normalized = NULL
  WHERE id = NEW.id;
END;

-- Backfill pure-ASCII addresses without CR/LF/tab/control whitespace directly
-- in SQL (identical to JS normalizeContactEmail). Any row with non-ASCII
-- Unicode or control whitespace remains NULL for backfillMemberNormalizedEmails().
UPDATE community_members
SET email_normalized = LOWER(TRIM(email))
WHERE email_normalized IS NULL
  AND LENGTH(CAST(email AS BLOB)) = LENGTH(email)
  AND email NOT GLOB '*[' || CHAR(9) || CHAR(10) || CHAR(11) || CHAR(12) || CHAR(13) || ']*';
