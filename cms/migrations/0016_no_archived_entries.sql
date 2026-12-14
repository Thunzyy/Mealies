-- Archiving is gone: deleting an entry now erases it. Former archived entries become drafts, so the admin
-- can review them and save or delete them. An archived entry still in the current snapshot keeps that published version.
UPDATE entries SET document=json_set(document,'$.status','draft'),revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE json_extract(document,'$.status')='archived';
-- Saving now publishes everything ready: a ready entry without an available image would block every publication.
UPDATE entries SET document=json_set(document,'$.status','draft'),revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE json_extract(document,'$.status')='ready' AND (json_extract(document,'$.image.hash') IS NULL
  OR NOT EXISTS(SELECT 1 FROM media WHERE hash=json_extract(entries.document,'$.image.hash') AND uploaded=1));
UPDATE catalogue_state SET draft_revision=draft_revision+1 WHERE id=1;
