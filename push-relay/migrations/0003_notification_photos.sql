-- One thumbnail per event shared by the recipient jobs. Never store original Mealie URLs.
CREATE TABLE IF NOT EXISTS notification_photos (
  id TEXT PRIMARY KEY,
  jpeg TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notification_photos_expiry ON notification_photos(expires_at);
