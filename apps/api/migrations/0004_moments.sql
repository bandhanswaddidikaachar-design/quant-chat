CREATE TABLE feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  media_type INTEGER NOT NULL, -- 0 text, 1 images, 2 video
  media TEXT NOT NULL,         -- JSON array of file URLs
  permission TEXT NOT NULL,    -- privacy, open, partVisible, notAnyone
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX feeds_user ON feeds(user_id, id);

-- The listed people for partVisible (only they) and notAnyone (everyone but them).
CREATE TABLE feed_audience (
  feed_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (feed_id, user_id)
);

CREATE TABLE feed_likes (
  feed_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (feed_id, user_id)
);

CREATE TABLE feed_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  reply_comment_id INTEGER,
  reply_uid INTEGER,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX feed_comments_feed ON feed_comments(feed_id, id);
