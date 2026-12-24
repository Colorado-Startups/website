-- Unified profile claims, Steward Certification, claim edit requests, and
-- Economic Development & SBDC nomination intake queue.
-- Zero IP addresses are stored in any table here.

CREATE TABLE IF NOT EXISTS member_certifications (
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  cert_version TEXT NOT NULL,
  score INTEGER NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  attested_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, cert_version)
);

CREATE TABLE IF NOT EXISTS profile_claims (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  directory_type TEXT NOT NULL CHECK (
    directory_type IN ('startuper', 'startup', 'investor', 'mentor', 'sponsor', 'economic-development')
  ),
  entity_kind TEXT NOT NULL CHECK (entity_kind IN ('organization', 'individual')),
  target_id TEXT,
  display_name TEXT NOT NULL,
  website_url TEXT,
  linkedin_url TEXT,
  role_title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'disputed', 'rejected', 'revoked')),
  verification_method TEXT NOT NULL CHECK (
    verification_method IN ('self_verified', 'domain_match', 'manual_review', 'dispute_review')
  ),
  cert_version TEXT NOT NULL,
  attested_at TEXT NOT NULL,
  verified_at TEXT,
  dispute_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_claims_unique_target
  ON profile_claims(member_id, directory_type, target_id)
  WHERE target_id IS NOT NULL AND status IN ('pending', 'verified', 'disputed');
CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_claims_one_verified_target
  ON profile_claims(directory_type, target_id)
  WHERE target_id IS NOT NULL AND status = 'verified';
CREATE INDEX IF NOT EXISTS idx_profile_claims_member
  ON profile_claims(member_id);
CREATE INDEX IF NOT EXISTS idx_profile_claims_lookup
  ON profile_claims(directory_type, target_id, status);
CREATE INDEX IF NOT EXISTS idx_profile_claims_status
  ON profile_claims(status);

CREATE TABLE IF NOT EXISTS profile_claim_edits (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES profile_claims(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_profile_claim_edits_claim
  ON profile_claim_edits(claim_id);
CREATE INDEX IF NOT EXISTS idx_profile_claim_edits_status
  ON profile_claim_edits(status);

-- Private intake queue for Economic Development & SBDC past-year impact figures
-- (Capital & Grants Facilitated $, Businesses Assisted count, Jobs Supported count).
-- Raw figures stay in D1 only and purge 180 days after submission if unclaimed by an edition.
CREATE TABLE IF NOT EXISTS econ_dev_nominations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  edition_id TEXT,
  payload TEXT NOT NULL,
  financials_deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_econ_dev_nominations_status
  ON econ_dev_nominations(status);
CREATE INDEX IF NOT EXISTS idx_econ_dev_nominations_edition
  ON econ_dev_nominations(edition_id);
