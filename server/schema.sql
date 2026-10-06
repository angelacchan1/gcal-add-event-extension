-- GCal Add Event usage server. Run once:
--   npx --yes wrangler d1 execute gcal-add-event-usage --remote --file=schema.sql
--
-- Holds only random install IDs, the extension version, and dates (UTC). No IP addresses,
-- no names, no events, no pages.

-- One row per install, ever: how many people have installed the extension.
CREATE TABLE IF NOT EXISTS installs (
  install_id TEXT PRIMARY KEY,
  first_day TEXT NOT NULL
);

-- One row per install per day it was seen: active users. `used` is 1 when the extension was
-- actually used that day (not just installed). Rows older than 90 days are deleted every night.
CREATE TABLE IF NOT EXISTS daily (
  install_id TEXT NOT NULL,
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (install_id, day)
);
CREATE INDEX IF NOT EXISTS daily_by_day ON daily (day);
