-- One row per QuantID sign-in attempt. Single use: consumed_at is set by the callback in the same statement that reads it.
-- Only hashes of the state and the browser cookie are stored. The PKCE verifier is kept because the token exchange needs it.
CREATE TABLE quantid_flows (
  state_hash TEXT PRIMARY KEY,
  cookie_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX quantid_flows_expires ON quantid_flows(expires_at);
