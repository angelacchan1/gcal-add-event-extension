-- Counts only; no prompts, documents or model responses are stored.
CREATE TABLE IF NOT EXISTS ai_daily_usage (
  day TEXT NOT NULL,
  account_id TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day, account_id)
);
