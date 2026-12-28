-- Decision 150 (2026-12-27): update applications role CHECK constraint and
-- remap existing region slugs/roles to the 7 locked USGS-verified regions.
--
-- Rebuilds `applications` using the D1-safe copy pattern (no PRAGMA needed),
-- preserving all existing rows and keeping exact CHECK parity with
-- APPLY_ROLE_IDS in packages/shared/src/apply.ts.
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
      'fluxon-ridge-connector',
      'plasma-prairie-connector',
      'neuron-basin-connector',
      'graviton-upland-connector',
      'therma-mesa-connector',
      'zeolite-plateau-connector',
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
      'fruita-host',
      'grand-junction-host',
      'events-maintainer',
      'investors-maintainer',
      'perks-maintainer',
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
  id, created_at, status,
  CASE role
    WHEN 'space-peak-connector' THEN 'fluxon-ridge-connector'
    WHEN 'fusion-canyon-connector' THEN 'plasma-prairie-connector'
    WHEN 'genome-basin-connector' THEN 'neuron-basin-connector'
    WHEN 'aero-plateau-connector' THEN 'graviton-upland-connector'
    WHEN 'therma-caldera-connector' THEN 'therma-mesa-connector'
    WHEN 'helios-mesa-connector' THEN 'zeolite-plateau-connector'
    ELSE role
  END,
  name, email, based_in, linkedin, why, badges, anything_else, consent_at, decided_at, contact_deleted_at
FROM applications;

DROP TABLE applications;
ALTER TABLE applications_new RENAME TO applications;
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications (status);

-- Idempotent region slug updates for community members and event submissions.
UPDATE community_members SET region = CASE region
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE region
END
WHERE region IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

UPDATE event_submissions SET region = CASE region
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE region
END
WHERE region IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');
