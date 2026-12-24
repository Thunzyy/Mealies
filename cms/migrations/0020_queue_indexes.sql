-- Limit live queue maintenance to actionable items, independent of completed batch history.
CREATE INDEX batch_analyzing_expiry ON contribution_batch_items(lease_expires_at) WHERE status='analyzing';
CREATE INDEX batch_pending_order ON contribution_batch_items(batch_id, contribution_id) WHERE status='pending';
CREATE INDEX batch_image_queue ON contribution_batch_items(image_status, contribution_id);
CREATE INDEX generation_pending_order ON generation_jobs(run_state, created_at, id) WHERE status='pending';
