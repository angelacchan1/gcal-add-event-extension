-- GCal Add Event usage server. Run once for a new database:
--   npx --yes wrangler d1 execute gcal-add-event-usage --remote --file=schema.sql
-- A database made before version 0.8 also needs migrations/0002_features_and_os.sql (once).
--
-- Usage tables hold random install IDs, extension versions, and UTC dates.
-- Account metadata is stored separately below. No IP addresses or page contents.

-- One row per install, ever: how many people have installed the extension.
CREATE TABLE IF NOT EXISTS installs (
  install_id TEXT PRIMARY KEY,
  first_day TEXT NOT NULL
);

-- One row per install per day it was seen: active users. `used` is 1 when the extension was
-- actually used that day (not just installed); `features` holds yes/no bits for the features used
-- that day (see FEATURE_BITS in src/worker.js); `os` is the computer's kind (mac, win, linux, cros,
-- other). Rows older than 90 days are deleted every night.
CREATE TABLE IF NOT EXISTS daily (
  install_id TEXT NOT NULL,
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  features INTEGER NOT NULL DEFAULT 0,
  os TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (install_id, day)
);
CREATE INDEX IF NOT EXISTS daily_by_day ON daily (day);

-- Personal dashboard metadata, isolated by Google's verified subject ID.
-- No titles, images, page text, locations, or event times.
CREATE TABLE IF NOT EXISTS account_events (
  account_id TEXT NOT NULL,
  id TEXT NOT NULL,
  added_on TEXT NOT NULL,
  record TEXT NOT NULL,
  PRIMARY KEY (account_id, id)
);
CREATE INDEX IF NOT EXISTS account_events_by_day ON account_events (account_id, added_on);

-- Privacy-safe service counters. No request bodies, URLs, tokens, identities, or IPs.
CREATE TABLE IF NOT EXISTS ops_daily (
  day TEXT NOT NULL,
  service TEXT NOT NULL CHECK (service IN ('login', 'worker', 'calendar')),
  status INTEGER NOT NULL CHECK (status BETWEEN 100 AND 599),
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service, status)
);
-- Counts only; no prompts, documents or model responses are stored.
CREATE TABLE IF NOT EXISTS ai_daily_usage (
  day TEXT NOT NULL,
  account_id TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day, account_id)
);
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
