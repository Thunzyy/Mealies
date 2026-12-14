CREATE TABLE contribution_photos (
  contribution_id INTEGER PRIMARY KEY REFERENCES contributions(id),
  hash TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('uploading','pending','adopted','rejected')),
  created_at TEXT NOT NULL,
  lease_token TEXT,
  lease_until TEXT,
  cleaned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX contribution_photos_created ON contribution_photos(created_at);
CREATE INDEX contribution_photos_status ON contribution_photos(status,cleaned);
CREATE TABLE contribution_photo_days (
  day TEXT PRIMARY KEY,
  received INTEGER NOT NULL
);
