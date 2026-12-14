-- Each reachability decision carries its own lifetime: transient failures are retried sooner.
ALTER TABLE instances ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
