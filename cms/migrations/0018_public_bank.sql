-- Public bank: the images already copied to the public bucket, and the publication it mirrors.
-- -1 means nothing mirrored yet, so the first run writes the current publication.
CREATE TABLE public_bank_objects (hash TEXT PRIMARY KEY);
ALTER TABLE catalogue_state ADD COLUMN bank_revision INTEGER NOT NULL DEFAULT -1;
