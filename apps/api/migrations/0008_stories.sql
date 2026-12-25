CREATE TABLE stories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  media_type INTEGER NOT NULL, -- 0 text, 1 image, 2 video
  media_key TEXT,              -- R2 key under story/<uid>/, NULL for text or once the file is gone
  origin TEXT NOT NULL,        -- for building the file URL
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX stories_user ON stories(user_id, expires_at);

CREATE TABLE story_views (
  story_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (story_id, user_id)
);
