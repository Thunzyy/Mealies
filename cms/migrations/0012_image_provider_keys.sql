-- API keys for image providers. Written by the admin, read only by the relay claim.
CREATE TABLE provider_keys (
 provider TEXT PRIMARY KEY CHECK(provider IN ('openai','gemini')),
 api_key TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
