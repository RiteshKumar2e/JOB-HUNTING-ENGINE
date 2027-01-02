CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  verified_at TEXT,
  database_name TEXT,
  database_url TEXT,
  database_secret TEXT,
  created_at TEXT NOT NULL,
  seen_at TEXT
);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_account ON sessions(account_id);

-- One-time links: verify an address, or choose a new password.
CREATE TABLE links (
  hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE phones (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  hash TEXT NOT NULL UNIQUE
);

CREATE TABLE attempts (key TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX attempts_key ON attempts(key, at);

CREATE TABLE flags (name TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  account_id INTEGER,
  action TEXT NOT NULL
);
