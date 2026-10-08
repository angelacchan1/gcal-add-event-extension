-- Version 0.8: count which features were used each day and the computer's kind, for the admin's
-- feature adoption, onboarding funnel, and device filter. Run once on a database made before 0.8:
--   npx --yes wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0002_features_and_os.sql
-- (Running it twice fails with "duplicate column name", which is harmless.)
ALTER TABLE daily ADD COLUMN features INTEGER NOT NULL DEFAULT 0;
ALTER TABLE daily ADD COLUMN os TEXT NOT NULL DEFAULT '';
