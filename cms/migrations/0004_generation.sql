CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 1, document TEXT NOT NULL);
CREATE TABLE generation_jobs (
 id TEXT PRIMARY KEY,
 entry_id TEXT NOT NULL REFERENCES entries(id),
 entry_revision INTEGER NOT NULL,
 prompt TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
 image_hash TEXT,
 created_at TEXT NOT NULL,
 completed_at TEXT
);
CREATE UNIQUE INDEX one_pending_generation ON generation_jobs(entry_id) WHERE status='pending';
CREATE INDEX generation_created ON generation_jobs(created_at);
