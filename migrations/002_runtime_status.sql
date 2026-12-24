-- Runtime heartbeat and recent bot activity for the Chryna dashboard.
-- The website considers the bot online only while the heartbeat is fresh.

CREATE TABLE IF NOT EXISTS bot_runtime_status (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  instance_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'offline',
  bot_user_id TEXT,
  started_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  guild_count INTEGER NOT NULL DEFAULT 0,
  total_members BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bot_activity (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS bot_activity_recent_idx ON bot_activity (created_at DESC);
CREATE INDEX IF NOT EXISTS bot_activity_guild_recent_idx ON bot_activity (guild_id, created_at DESC);
