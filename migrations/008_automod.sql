ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS automod JSONB NOT NULL DEFAULT '{"enabled":false}'::jsonb;

CREATE TABLE IF NOT EXISTS automod_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  rule TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS automod_events_guild_created_idx ON automod_events (guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS automod_events_member_created_idx ON automod_events (guild_id, user_id, created_at DESC);
