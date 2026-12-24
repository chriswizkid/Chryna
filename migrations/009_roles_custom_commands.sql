ALTER TABLE guild_configs
  ADD COLUMN IF NOT EXISTS role_automation JSONB NOT NULL DEFAULT '{"joinRoleId":null,"boostRoleId":null,"secondBoostRoleId":null}'::jsonb,
  ADD COLUMN IF NOT EXISTS role_manager_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE custom_commands
  ADD COLUMN IF NOT EXISTS run_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_run_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

CREATE INDEX IF NOT EXISTS custom_commands_guild_enabled_idx ON custom_commands (guild_id, enabled);

CREATE TABLE IF NOT EXISTS guild_entitlements (
  guild_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','premium')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_boost_events (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  boost_count INTEGER NOT NULL DEFAULT 0,
  last_boost_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id,user_id)
);
