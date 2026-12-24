-- Seven-day retention for transcript content and delivered file messages.
ALTER TABLE ticket_transcripts
  ALTER COLUMN content DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dm_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS dm_message_id TEXT,
  ADD COLUMN IF NOT EXISTS delivery_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS delivery_message_id TEXT;

CREATE INDEX IF NOT EXISTS ticket_transcripts_expiry_idx
  ON ticket_transcripts (expires_at)
  WHERE expired_at IS NULL;
