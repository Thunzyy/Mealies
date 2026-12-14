ALTER TABLE generation_jobs ADD COLUMN run_state TEXT NOT NULL DEFAULT 'queued';
ALTER TABLE generation_jobs ADD COLUMN lease_token TEXT;
ALTER TABLE generation_jobs ADD COLUMN lease_expires_at TEXT;
ALTER TABLE generation_jobs ADD COLUMN started_at TEXT;
ALTER TABLE generation_jobs ADD COLUMN error_code TEXT;
CREATE TABLE generation_relay (id INTEGER PRIMARY KEY CHECK(id=1), last_seen TEXT NOT NULL);
