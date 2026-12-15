-- Private intake queues for rolling community sponsor ($) and mentor (hours)
-- submissions. Raw figures stay in D1 only and are purged 180 days after
-- submission if unclaimed by an edition.

CREATE TABLE IF NOT EXISTS sponsor_nominations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  edition_id TEXT,
  payload TEXT NOT NULL,
  financials_deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sponsor_nominations_status ON sponsor_nominations (status);
CREATE INDEX IF NOT EXISTS idx_sponsor_nominations_edition ON sponsor_nominations (edition_id);

CREATE TABLE IF NOT EXISTS mentor_nominations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  edition_id TEXT,
  payload TEXT NOT NULL,
  financials_deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mentor_nominations_status ON mentor_nominations (status);
CREATE INDEX IF NOT EXISTS idx_mentor_nominations_edition ON mentor_nominations (edition_id);
