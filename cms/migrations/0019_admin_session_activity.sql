-- Old sessions have no trustworthy activity timestamp. Require a fresh login.
ALTER TABLE admin_sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
