CREATE TABLE contribution_batches (
 id TEXT PRIMARY KEY,
 status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','cancelled')),
 model TEXT NOT NULL,
 effort TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX one_contribution_batch ON contribution_batches(status) WHERE status='running';
CREATE TABLE contribution_batch_items (
 batch_id TEXT NOT NULL REFERENCES contribution_batches(id),
 contribution_id INTEGER NOT NULL REFERENCES contributions(id),
 status TEXT NOT NULL DEFAULT 'pending',
 decision TEXT,
 reason TEXT,
 entry_id TEXT REFERENCES entries(id),
 image_status TEXT NOT NULL DEFAULT 'none',
 generation_id TEXT REFERENCES generation_jobs(id),
 lease_token TEXT,
 lease_expires_at TEXT,
 catalogue_revision INTEGER,
 PRIMARY KEY(batch_id,contribution_id)
);
CREATE TABLE contribution_analysis_runs (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, model TEXT NOT NULL);
CREATE INDEX analysis_runs_date ON contribution_analysis_runs(started_at);
CREATE TABLE relay_capabilities (id INTEGER PRIMARY KEY CHECK(id=1), models TEXT NOT NULL, updated_at TEXT NOT NULL);
ALTER TABLE generation_jobs ADD COLUMN batch_id TEXT REFERENCES contribution_batches(id);
