-- Link fan_ratings to immutable community_members.id so each verified account
-- holds at most one active rating per entity across email changes and editions.

ALTER TABLE fan_ratings ADD COLUMN member_id TEXT REFERENCES community_members(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fan_ratings_member_target
  ON fan_ratings (target_type, target_id, member_id)
  WHERE member_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fan_ratings_member_id
  ON fan_ratings (member_id)
  WHERE member_id IS NOT NULL;
