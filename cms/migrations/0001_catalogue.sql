CREATE TABLE catalogue_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  draft_revision INTEGER NOT NULL DEFAULT 0,
  publication_revision INTEGER NOT NULL DEFAULT 0,
  current_snapshot TEXT
);
INSERT INTO catalogue_state(id) VALUES (1);
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  document TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE media (
  hash TEXT PRIMARY KEY,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size INTEGER NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL UNIQUE,
  document TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','rejected')),
  created_at TEXT NOT NULL,
  UNIQUE(normalized_name, language)
);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
