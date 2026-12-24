-- Ticket configuration for dashboard- and Discord-managed ticket panels.
CREATE TABLE IF NOT EXISTS ticket_configs (
  guild_id TEXT PRIMARY KEY,
  panel_channel_id TEXT,
  panel_message_id TEXT,
  category_id TEXT,
  support_role_id TEXT,
  ticket_counter INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tickets_guild_status_created_idx
  ON tickets (guild_id, status, created_at DESC);
