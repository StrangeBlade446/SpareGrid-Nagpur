-- Additive migration. No change to the public exchange or its schema version.
CREATE TABLE IF NOT EXISTS stockroom (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  record TEXT NOT NULL,
  verified INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner, identity_key)
);
CREATE INDEX IF NOT EXISTS stockroom_by_owner ON stockroom (owner, verified DESC);
