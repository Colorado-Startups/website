-- Automated Slack onboarding consent log and founders waitlist newsletter opt-in.
-- Preserves existing columns and CHECK constraints on slack_join_requests and
-- founders_waitlist. No IP address is stored.
ALTER TABLE slack_join_requests ADD COLUMN consent_code_of_conduct INTEGER NOT NULL DEFAULT 0 CHECK (consent_code_of_conduct IN (0, 1));
ALTER TABLE slack_join_requests ADD COLUMN consent_terms INTEGER NOT NULL DEFAULT 0 CHECK (consent_terms IN (0, 1));
ALTER TABLE slack_join_requests ADD COLUMN consent_privacy INTEGER NOT NULL DEFAULT 0 CHECK (consent_privacy IN (0, 1));
ALTER TABLE slack_join_requests ADD COLUMN consent_at TEXT;
ALTER TABLE slack_join_requests ADD COLUMN consent_version TEXT;
ALTER TABLE slack_join_requests ADD COLUMN invite_sent_at TEXT;

ALTER TABLE founders_waitlist ADD COLUMN newsletter INTEGER NOT NULL DEFAULT 0 CHECK (newsletter IN (0, 1));
