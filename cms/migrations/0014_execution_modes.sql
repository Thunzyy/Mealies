-- Execution modes: where analysis and image generation run (cms, server, pc).
-- Presence moves from generation_relay and relay_capabilities to one executors row per place. The old tables are dropped by 0015.
CREATE TABLE executors (
 role TEXT PRIMARY KEY CHECK(role IN ('cms','server','pc')),
 last_seen TEXT NOT NULL,
 models TEXT NOT NULL DEFAULT '[]',
 protocol INTEGER NOT NULL DEFAULT 1
);
INSERT INTO executors(role,last_seen,models)
 SELECT 'pc', r.last_seen, COALESCE((SELECT c.models FROM relay_capabilities c WHERE c.id=1),'[]')
 FROM generation_relay r WHERE r.id=1;
CREATE TABLE provider_keys_new (
 provider TEXT PRIMARY KEY CHECK(provider IN ('openai','gemini','anthropic')),
 api_key TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
INSERT INTO provider_keys_new(provider,api_key,updated_at) SELECT provider,api_key,updated_at FROM provider_keys;
DROP TABLE provider_keys;
ALTER TABLE provider_keys_new RENAME TO provider_keys;
ALTER TABLE contribution_batches ADD COLUMN provider TEXT NOT NULL DEFAULT '';
ALTER TABLE contribution_batches ADD COLUMN runner TEXT NOT NULL DEFAULT 'pc';
-- The executor that holds an image job, so its heartbeats refresh the right presence. Older jobs stay NULL, read as pc.
ALTER TABLE generation_jobs ADD COLUMN runner TEXT CHECK(runner IN ('cms','server','pc'));
