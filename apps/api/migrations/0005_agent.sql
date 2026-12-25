CREATE TABLE agent_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,       -- space separated: chat.read chat.send
  room_ids TEXT,              -- JSON array, or NULL for every chat
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER,
  last_read_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX agent_grants_user ON agent_grants(user_id);

-- Messages an agent proposed. Nothing is sent until the user confirms.
CREATE TABLE agent_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grant_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  room_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  tainted INTEGER NOT NULL,
  status TEXT NOT NULL,       -- pending, sending, sent, rejected, failed
  idempotency_key TEXT NOT NULL,
  message_id INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE (grant_id, idempotency_key)
);
CREATE INDEX agent_actions_user ON agent_actions(user_id, status);
