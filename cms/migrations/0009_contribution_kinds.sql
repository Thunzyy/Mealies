-- Rebuild both tables together to keep existing batch references valid with foreign keys enabled.
ALTER TABLE contributions RENAME TO contributions_legacy;
ALTER TABLE contribution_batch_items RENAME TO contribution_batch_items_legacy;
CREATE TABLE contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  language TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'food' CHECK (kind IN ('food','tool')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','rejected')),
  created_at TEXT NOT NULL,
  entry_id TEXT REFERENCES entries(id),
  resolved_at TEXT,
  UNIQUE(kind, normalized_name, language)
);
INSERT INTO contributions(id,name,normalized_name,language,kind,status,created_at,entry_id,resolved_at)
SELECT c.id,c.name,c.normalized_name,c.language,COALESCE(json_extract(e.document,'$.kind'),'food'),
       c.status,c.created_at,c.entry_id,c.resolved_at
FROM contributions_legacy c LEFT JOIN entries e ON e.id=c.entry_id;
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
INSERT INTO contribution_batch_items SELECT * FROM contribution_batch_items_legacy;
DROP TABLE contribution_batch_items_legacy;
DROP TABLE contributions_legacy;
CREATE INDEX contributions_status_id ON contributions(status,id DESC);
