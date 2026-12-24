-- Optional ticket transcript delivery and website transcript metadata.
ALTER TABLE ticket_panels
  ADD COLUMN IF NOT EXISTS transcript_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS transcript_channel_mode TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS transcript_channel_id TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ticket_panels_transcript_channel_mode_check'
  ) THEN
    ALTER TABLE ticket_panels
      ADD CONSTRAINT ticket_panels_transcript_channel_mode_check
      CHECK (transcript_channel_mode IN ('existing', 'create', 'none'));
  END IF;
END $$;

ALTER TABLE ticket_transcripts
  ADD COLUMN IF NOT EXISTS file_name TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT;
