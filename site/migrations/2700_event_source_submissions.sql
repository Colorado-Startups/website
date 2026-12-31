-- Self-serve recurring calendar feed intake (Luma, Meetup, ICS, or web page).
-- Workers never fetch submitted URLs; rows are stored for offline verification
-- and auto-purged after 90 days (worker/routes/event-source-submit.ts).

CREATE TABLE IF NOT EXISTS event_source_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  feed_url TEXT,
  kind TEXT NOT NULL,
  region TEXT NOT NULL,
  notes TEXT,
  submitter_email TEXT
);

CREATE INDEX IF NOT EXISTS idx_event_source_submissions_status
  ON event_source_submissions (status);
