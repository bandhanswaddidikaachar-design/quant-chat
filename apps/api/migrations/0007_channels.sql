CREATE TABLE channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                  -- channel, official
  handle TEXT NOT NULL UNIQUE,         -- kept after deletion so it cannot be taken over
  name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '001',
  verified INTEGER NOT NULL DEFAULT 0, -- set by the operator only
  created_at INTEGER NOT NULL,
  last_post_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX channels_owner ON channels(owner_id);

CREATE TABLE channel_follows (
  channel_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  last_read_post_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX channel_follows_user ON channel_follows(user_id);

CREATE TABLE channel_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  media_type INTEGER NOT NULL, -- 0 text, 1 images, 2 video
  media TEXT NOT NULL,         -- JSON array of file URLs
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX channel_posts_channel ON channel_posts(channel_id, id);
