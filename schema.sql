CREATE TABLE IF NOT EXISTS records (
  id          TEXT PRIMARY KEY,
  time        INTEGER NOT NULL,
  amount      INTEGER NOT NULL,
  type        TEXT NOT NULL,
  method      TEXT NOT NULL DEFAULT 'bottle',
  minutes     INTEGER NOT NULL DEFAULT 0,
  side        TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  deleted     INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_records_time ON records (time DESC);
CREATE INDEX IF NOT EXISTS idx_records_updated ON records (updated_at);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
