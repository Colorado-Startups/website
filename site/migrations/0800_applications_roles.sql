-- L19 seat applications: expand role CHECK constraint to match all 23 Hub-and-Spoke
-- volunteer seats in APPLY_ROLE_IDS (packages/shared/src/apply.ts).
--
-- Rebuilds `applications` using the D1-safe copy pattern (no PRAGMA needed) so existing rows
-- are preserved and site/test/unit/l19/apply-schema.test.ts verifies exact CHECK parity.
CREATE TABLE applications_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'accepted', 'declined')),
  role TEXT NOT NULL
    CHECK (role IN (
      'slack-community-lead',
      'linkedin-network-captain',
      'photon-mountain-connector',
      'space-peak-connector',
      'fusion-canyon-connector',
      'genome-basin-connector',
      'aero-plateau-connector',
      'therma-mesa-connector',
      'boulder-host',
      'denver-host',
      'golden-arvada-host',
      'downtown-springs-westside-host',
      'north-springs-host',
      'south-springs-fountain-host',
      'fort-collins-host',
      'loveland-host',
      'windsor-host',
      'aurora-anschutz-host',
      'glendale-cherry-hills-host',
      'centennial-greenwood-village-host',
      'lone-tree-air-space-host',
      'bayfield-pagosa-host',
      'durango-host'
    )),
  name TEXT,
  email TEXT,
  based_in TEXT,
  linkedin TEXT,
  why TEXT,
  badges TEXT CHECK (badges IS NULL OR json_valid(badges)),
  anything_else TEXT,
  consent_at TEXT NOT NULL,
  decided_at TEXT,
  contact_deleted_at TEXT,
  CHECK (
    status IN ('new', 'reviewing')
    OR (name IS NULL AND email IS NULL AND based_in IS NULL AND linkedin IS NULL
        AND why IS NULL AND badges IS NULL AND anything_else IS NULL)
  )
);

INSERT INTO applications_new
  (id, created_at, status, role, name, email, based_in, linkedin, why, badges, anything_else, consent_at, decided_at, contact_deleted_at)
SELECT
  id, created_at, status, role, name, email, based_in, linkedin, why, badges, anything_else, consent_at, decided_at, contact_deleted_at
FROM applications;

DROP TABLE applications;
ALTER TABLE applications_new RENAME TO applications;
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications (status);
