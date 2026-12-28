-- Additive migration for accounts, sessions, alerts, real part photos, metadata and partial reservations.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  company TEXT NOT NULL,
  area TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  pass_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires INTEGER NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions (account_id);

CREATE TABLE IF NOT EXISTS post_meta (
  post_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  original_qty INTEGER,
  gstin TEXT,
  verified_account INTEGER NOT NULL DEFAULT 0,
  stockroom_id TEXT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS post_meta_stockroom ON post_meta (owner, stockroom_id);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  reply_id TEXT NOT NULL,
  respondent_owner TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS reservations_by_post ON reservations (post_id);
CREATE INDEX IF NOT EXISTS reservations_by_respondent ON reservations (respondent_owner);

CREATE TABLE IF NOT EXISTS post_media (
  post_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  mime TEXT NOT NULL,
  data_b64 TEXT NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  recipient_owner TEXT NOT NULL,
  kind TEXT NOT NULL,
  post_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at INTEGER,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS alerts_by_owner ON alerts (recipient_owner, created DESC);
