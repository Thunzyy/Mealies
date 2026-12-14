ALTER TABLE contributions ADD COLUMN tool_name_key TEXT;
CREATE INDEX contributions_tool_name ON contributions(tool_name_key, language) WHERE kind='tool';
CREATE INDEX contributions_tool_keys_missing ON contributions(id) WHERE kind='tool' AND tool_name_key IS NULL;
