-- When a draft was claimed for sending, so one left behind by a dead Worker can be settled.
ALTER TABLE agent_actions ADD COLUMN claimed_at INTEGER;

-- HuLa compares room ids with user ids in places, and treats room 1 specially. New rooms start far above any user id.
UPDATE sqlite_sequence SET seq = 1000000000 WHERE name = 'rooms' AND seq < 1000000000;
INSERT INTO sqlite_sequence (name, seq) SELECT 'rooms', 1000000000 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'rooms');
