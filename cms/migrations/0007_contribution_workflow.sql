ALTER TABLE contributions ADD COLUMN entry_id TEXT REFERENCES entries(id);
ALTER TABLE contributions ADD COLUMN resolved_at TEXT;
CREATE INDEX contributions_status_id ON contributions(status,id DESC);
