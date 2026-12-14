CREATE TABLE admin_account (
  id INTEGER PRIMARY KEY CHECK(id=1),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
CREATE TABLE admin_setup_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE TABLE admin_login_limit (
  id INTEGER PRIMARY KEY CHECK(id=1),
  window INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
