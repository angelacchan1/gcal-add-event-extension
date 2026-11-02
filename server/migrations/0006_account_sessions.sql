-- Verified Google identities, with no email-based existence lookup.
CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
-- Treat existing dashboard users with saved event metadata as returning accounts.
INSERT OR IGNORE INTO accounts (account_id, created_at)
SELECT DISTINCT account_id, 0 FROM account_events;
-- Only hashes of random session credentials are retained; never Google tokens.
CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  profile TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS account_sessions_by_expiry ON account_sessions (expires_at);
