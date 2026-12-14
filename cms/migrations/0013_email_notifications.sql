-- Email notifications for new catalogue requests. The SMTP password is write-only for the admin API.
CREATE TABLE notification_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 document TEXT NOT NULL,
 smtp_password TEXT,
 updated_at TEXT NOT NULL
);
CREATE TABLE notification_state (
 id INTEGER PRIMARY KEY CHECK(id=1),
 last_sent_at TEXT,
 last_daily_date TEXT,
 consecutive_failures INTEGER NOT NULL DEFAULT 0,
 last_attempt_at TEXT,
 last_error TEXT,
 last_error_at TEXT,
 lease_token TEXT,
 lease_until TEXT,
 dirty INTEGER NOT NULL DEFAULT 1
);
INSERT INTO notification_state(id) VALUES(1);
-- notification_seen references contributions(id). A future migration that rebuilds contributions (create, copy,
-- drop, rename) must rebuild notification_seen too, and recreate the triggers below on contributions and
-- contribution_photos, since dropping a table drops its triggers.
CREATE TABLE notification_seen (
 contribution_id INTEGER NOT NULL REFERENCES contributions(id),
 kind TEXT NOT NULL CHECK(kind IN ('name','photo')),
 notified_at TEXT NOT NULL,
 PRIMARY KEY(contribution_id, kind)
);
-- dirty = 1 when a request may have changed since the last run. The minute cron skips the lease and the
-- request queries while it is 0 in immediate and grouped mode. Each trigger body is one statement ending in END.
-- The triggers write only when the flag is clear, since D1 adds trigger writes to meta.changes (count rows with RETURNING).
CREATE TRIGGER notification_dirty_contribution_insert AFTER INSERT ON contributions
BEGIN UPDATE notification_state SET dirty=1 WHERE id=1 AND dirty=0; END;
CREATE TRIGGER notification_dirty_contribution_status AFTER UPDATE OF status ON contributions
BEGIN UPDATE notification_state SET dirty=1 WHERE id=1 AND dirty=0; END;
CREATE TRIGGER notification_dirty_photo_insert AFTER INSERT ON contribution_photos
BEGIN UPDATE notification_state SET dirty=1 WHERE id=1 AND dirty=0; END;
CREATE TRIGGER notification_dirty_photo_status AFTER UPDATE OF status ON contribution_photos
BEGIN UPDATE notification_state SET dirty=1 WHERE id=1 AND dirty=0; END;
