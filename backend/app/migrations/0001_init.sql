CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  confirmed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'generated',
  updated_at TEXT NOT NULL
);

CREATE TABLE companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  slug TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT,
  last_status TEXT,
  last_error TEXT,
  UNIQUE (provider, slug)
);

CREATE TABLE searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  company_slug TEXT,
  external_id TEXT,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  work_mode TEXT,
  description TEXT NOT NULL DEFAULT '',
  salary TEXT,
  posted_at TEXT,
  url TEXT,
  apply_url TEXT,
  route TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'OPEN',
  shortlisted INTEGER NOT NULL DEFAULT 0,
  score REAL,
  breakdown TEXT NOT NULL DEFAULT '{}',
  flags TEXT NOT NULL DEFAULT '[]',
  search_id INTEGER,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX jobs_score ON jobs (score DESC);

CREATE TABLE resumes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  version INTEGER NOT NULL,
  filename TEXT NOT NULL,
  content TEXT NOT NULL,
  report TEXT NOT NULL,
  pdf BLOB NOT NULL,
  docx BLOB NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (job_id, version)
);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL UNIQUE REFERENCES jobs(id),
  status TEXT NOT NULL,
  resume_id INTEGER REFERENCES resumes(id),
  fields TEXT NOT NULL DEFAULT '[]',
  fields_source TEXT,
  review TEXT,
  review_token TEXT,
  review_shown_at TEXT,
  submit_attempted_at TEXT,
  confirmation TEXT,
  submitted_via TEXT,
  applied_at TEXT,
  follow_up_at TEXT,
  follow_up_done INTEGER NOT NULL DEFAULT 0,
  recruiter TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  prepared_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE application_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  at TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER,
  email_id TEXT,
  kind TEXT NOT NULL,
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  gmail_draft_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE emails (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL DEFAULT '',
  thread_id TEXT,
  received_at TEXT,
  jobs_found INTEGER NOT NULL DEFAULT 0,
  processed_at TEXT NOT NULL
);

CREATE TABLE oauth_tokens (
  provider TEXT PRIMARY KEY,
  email TEXT,
  scopes TEXT NOT NULL,
  secret TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE oauth_states (state TEXT PRIMARY KEY, verifier TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  command TEXT NOT NULL,
  status TEXT NOT NULL,
  log TEXT NOT NULL DEFAULT '[]',
  result TEXT,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  detail TEXT NOT NULL
);
