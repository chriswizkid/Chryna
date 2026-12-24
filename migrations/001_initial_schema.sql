-- Chryna PostgreSQL baseline schema.
-- This migration is applied first to the dedicated Neon development branch.
-- All Discord IDs are TEXT because Discord snowflakes must not be treated as numbers.

CREATE TABLE IF NOT EXISTS guild_configs (
  guild_id TEXT PRIMARY KEY,
  prefix TEXT NOT NULL DEFAULT '-',
  modules JSONB NOT NULL DEFAULT '{}'::jsonb,
  welcome JSONB NOT NULL DEFAULT '{"enabled": false}'::jsonb,
  goodbye JSONB NOT NULL DEFAULT '{"enabled": false}'::jsonb,
  invite_tracking JSONB NOT NULL DEFAULT '{"enabled": false}'::jsonb,
  audit_logs JSONB NOT NULL DEFAULT '{"enabled": false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT guild_configs_prefix_length CHECK (char_length(prefix) BETWEEN 1 AND 5)
);

CREATE TABLE IF NOT EXISTS runtime_locks (
  lock_id TEXT PRIMARY KEY,
  owner UUID NOT NULL,
  lease_until TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS runtime_locks_lease_until_idx ON runtime_locks (lease_until);

CREATE TABLE IF NOT EXISTS invite_events (
  guild_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  inviter_id TEXT,
  is_bot BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  PRIMARY KEY (guild_id, member_id)
);
CREATE INDEX IF NOT EXISTS invite_events_inviter_idx ON invite_events (guild_id, inviter_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS warnings (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  moderator_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS warnings_member_history_idx ON warnings (guild_id, user_id, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS staff_actions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  moderator_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS staff_actions_moderator_history_idx ON staff_actions (guild_id, moderator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS command_usage (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  command_name TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel_id TEXT,
  used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS command_usage_guild_command_idx ON command_usage (guild_id, command_name, used_at DESC);

-- Reserved foundation for dashboard-managed features that are not yet active in the bot.
CREATE TABLE IF NOT EXISTS tickets (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  ticket_number INTEGER NOT NULL,
  channel_id TEXT,
  creator_id TEXT NOT NULL,
  category TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  assigned_staff_id TEXT,
  transcript_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  UNIQUE (guild_id, ticket_number)
);

CREATE TABLE IF NOT EXISTS webhook_records (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  webhook_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  name TEXT NOT NULL,
  encrypted_token TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (guild_id, webhook_id)
);

CREATE TABLE IF NOT EXISTS audit_configs (
  guild_id TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  channel_id TEXT,
  events JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_commands (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  definition JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (guild_id, name)
);
