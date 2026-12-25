CREATE TABLE qr_codes (
  code_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,          -- user, group
  target_id INTEGER NOT NULL,  -- uid or room id
  created_by INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX qr_codes_target ON qr_codes(kind, target_id);
