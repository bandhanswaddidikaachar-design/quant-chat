CREATE TABLE blocks (
  user_id INTEGER NOT NULL,
  blocked_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks(blocked_id);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  snapshot TEXT NOT NULL, -- what the reporter saw, kept even if it is later recalled or removed
  status INTEGER NOT NULL DEFAULT 0, -- 0 open, 1 actioned, 2 dismissed
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX reports_status ON reports(status, id);

-- Originals of content taken down by the operator.
CREATE TABLE removed_content (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  removed_at INTEGER NOT NULL
);
