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
