-- Expiring reservation leases and newly allocated slot ownership tracking for
-- Resend contact syncs (website#527). Prevents interrupted 'reserving' claims
-- from getting stuck permanently and prevents first-sync creation failures
-- racing concurrent opt-outs from stranding free-tier contact cap slots.

ALTER TABLE community_members ADD COLUMN resend_claim_token TEXT;
ALTER TABLE community_members ADD COLUMN resend_claim_expires_at TEXT;
ALTER TABLE community_members ADD COLUMN resend_slot_owner TEXT;

CREATE INDEX IF NOT EXISTS idx_community_members_resend_claim_expires
  ON community_members(resend_sync_status, resend_claim_expires_at);
