CREATE TABLE IF NOT EXISTS ops_daily (
  day TEXT NOT NULL,
  service TEXT NOT NULL CHECK (service IN ('login', 'worker', 'calendar')),
  status INTEGER NOT NULL CHECK (status BETWEEN 100 AND 599),
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service, status)
);
