-- L19 seat applications: expand role CHECK constraint to match all 29 unified seats
-- (3 Community Captains, 6 Regional Connectors, 15 short City Hosts, and 5 Public
-- Repo Maintainers) in APPLY_ROLE_IDS (packages/shared/src/apply.ts).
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
      'linkedin-network-captain',
      'slack-community-lead',
      'community-organizer',
      'photon-mountain-connector',
      'space-peak-connector',
      'fusion-canyon-connector',
      'genome-basin-connector',
      'aero-plateau-connector',
      'therma-mesa-connector',
      'boulder-host',
      'denver-host',
      'golden-host',
      'downtown-springs-host',
      'north-springs-host',
      'south-springs-host',
      'fort-collins-host',
      'loveland-host',
      'windsor-host',
      'aurora-host',
      'glendale-host',
      'centennial-host',
      'lone-tree-host',
      'bayfield-host',
      'durango-host',
      'events-maintainer',
      'investors-maintainer',
      'resources-maintainer',
      'startups-maintainer',
      'website-maintainer'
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
  id,
  created_at,
  status,
  CASE role
    WHEN 'golden-arvada-host' THEN 'golden-host'
    WHEN 'downtown-springs-westside-host' THEN 'downtown-springs-host'
    WHEN 'south-springs-fountain-host' THEN 'south-springs-host'
    WHEN 'aurora-anschutz-host' THEN 'aurora-host'
    WHEN 'glendale-cherry-hills-host' THEN 'glendale-host'
    WHEN 'centennial-greenwood-village-host' THEN 'centennial-host'
    WHEN 'lone-tree-air-space-host' THEN 'lone-tree-host'
    WHEN 'bayfield-pagosa-host' THEN 'bayfield-host'
    ELSE role
  END,
  name,
  email,
  based_in,
  linkedin,
  why,
  badges,
  anything_else,
  consent_at,
  decided_at,
  contact_deleted_at
FROM applications;

DROP TABLE applications;
ALTER TABLE applications_new RENAME TO applications;
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications (status);
