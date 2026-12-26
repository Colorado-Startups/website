-- Private intake queue for Angel Investor past-year personal capital figures
-- (Personal Capital Invested $, optional Colorado checks count).
-- Raw figures stay in D1 only and purge 180 days after submission if unclaimed by an edition.
CREATE TABLE IF NOT EXISTS angel_nominations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  edition_id TEXT,
  payload TEXT NOT NULL,
  financials_deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_angel_nominations_status
  ON angel_nominations(status);
CREATE INDEX IF NOT EXISTS idx_angel_nominations_edition
  ON angel_nominations(edition_id);
