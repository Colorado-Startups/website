-- P2.2 private intake queues for investor nominations, verified fan ratings
-- and submitted events. Fan raters are salted hashes; no raw email address is
-- stored in either rating table.

CREATE TABLE IF NOT EXISTS investor_nominations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  edition_id TEXT,
  payload TEXT NOT NULL,
  financials_deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_investor_nominations_status ON investor_nominations (status);
CREATE INDEX IF NOT EXISTS idx_investor_nominations_edition ON investor_nominations (edition_id);

CREATE TABLE IF NOT EXISTS fan_rating_tokens (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  edition TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  rater_hash TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fan_rating_tokens_expires ON fan_rating_tokens (expires_at);

CREATE TABLE IF NOT EXISTS fan_ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  edition TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  rater_hash TEXT NOT NULL,
  scores_json TEXT NOT NULL,
  weighted_score REAL NOT NULL,
  note TEXT,
  UNIQUE(edition, target_type, target_id, rater_hash)
);
CREATE INDEX IF NOT EXISTS idx_fan_ratings_target ON fan_ratings (edition, target_type, target_id);

CREATE TABLE IF NOT EXISTS event_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  title TEXT NOT NULL,
  start_iso TEXT NOT NULL,
  end_iso TEXT,
  location TEXT,
  url TEXT,
  organizer TEXT NOT NULL,
  region TEXT NOT NULL,
  notes TEXT,
  submitter_email TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_submissions_status ON event_submissions (status);
