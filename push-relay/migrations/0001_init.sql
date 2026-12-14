-- Devices, keyed by a hash of the installation secret and the Mealie instance.
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token TEXT UNIQUE,
  language TEXT NOT NULL,
  events TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  manager INTEGER NOT NULL DEFAULT 0,
  activated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  tested_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX devices_channel ON devices(channel, enabled);

CREATE TABLE revoked_devices (id TEXT PRIMARY KEY, revoked_at INTEGER NOT NULL);

CREATE TABLE seen_events (
  channel TEXT NOT NULL, source TEXT NOT NULL, received_at INTEGER NOT NULL,
  PRIMARY KEY (channel, source)
);

-- One row per recipient device.
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  authorized_until INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  due_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at INTEGER,
  ticket TEXT,
  sent_token TEXT
);
CREATE INDEX messages_due ON messages(state, due_at);
CREATE INDEX messages_device ON messages(device_id);

-- Reachability decision per Mealie instance (hash of its normalized URL).
CREATE TABLE instances (id TEXT PRIMARY KEY, mode TEXT NOT NULL, checked_at INTEGER NOT NULL);
