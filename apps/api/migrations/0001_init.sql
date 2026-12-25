CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '001',
  sex INTEGER NOT NULL DEFAULT 1,
  resume TEXT NOT NULL DEFAULT '',
  status INTEGER NOT NULL DEFAULT 0, -- 0 active, 1 disabled
  online INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

-- Invite-only signup. The same table issues password reset codes for existing users.
CREATE TABLE invites (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  client_id TEXT NOT NULL,
  refresh_hash TEXT NOT NULL,
  prev_refresh_hash TEXT,
  rotated_at INTEGER,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_refresh ON sessions(refresh_hash);
CREATE INDEX sessions_prev_refresh ON sessions(prev_refresh_hash);

CREATE TABLE rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type INTEGER NOT NULL, -- 1 group, 2 direct
  name TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  account TEXT UNIQUE,
  direct_key TEXT UNIQUE, -- "<lowUid>:<highUid>" for direct rooms
  active_at INTEGER NOT NULL,
  dissolved_at INTEGER
);

CREATE TABLE members (
  room_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role INTEGER NOT NULL DEFAULT 3, -- 1 owner, 2 admin, 3 member
  my_name TEXT NOT NULL DEFAULT '',
  remark TEXT NOT NULL DEFAULT '',
  join_msg_id INTEGER NOT NULL DEFAULT 0, -- history visible after this message
  last_read_msg_id INTEGER NOT NULL DEFAULT 0,
  top INTEGER NOT NULL DEFAULT 0,
  hide INTEGER NOT NULL DEFAULT 0,
  shield INTEGER NOT NULL DEFAULT 0,
  mute INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX members_user ON members(user_id);

CREATE TABLE friends (
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  remark TEXT NOT NULL DEFAULT '',
  room_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE applies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  msg TEXT NOT NULL DEFAULT '',
  status INTEGER NOT NULL DEFAULT 0, -- 0 pending, 1 accepted, 2 rejected, 3 ignored
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX applies_to ON applies(to_id, status);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  client_msg_id TEXT NOT NULL,
  type INTEGER NOT NULL,
  body TEXT NOT NULL,
  recalled_by INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, room_id, client_msg_id)
);
CREATE INDEX messages_room ON messages(room_id, id);
CREATE INDEX messages_room_time ON messages(room_id, created_at);
