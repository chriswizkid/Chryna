-- Multi-panel, 3ST-style ticket engine for Chryna.
-- Keep ticket_configs for backwards compatibility while new panels are migrated.

CREATE TABLE IF NOT EXISTS ticket_panels (
  panel_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('single', 'multiple', 'selective')),
  panel_channel_id TEXT,
  panel_message_id TEXT,
  log_channel_id TEXT,
  title TEXT NOT NULL DEFAULT 'Contact Support',
  description TEXT NOT NULL DEFAULT 'Choose a ticket type below to get help.',
  color INTEGER NOT NULL DEFAULT 8488178,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ticket_counter INTEGER NOT NULL DEFAULT 0,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (guild_id, panel_id)
);
CREATE INDEX IF NOT EXISTS ticket_panels_guild_enabled_idx
  ON ticket_panels (guild_id, enabled, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_types (
  ticket_type_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  panel_id UUID NOT NULL,
  type_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT,
  button_style TEXT NOT NULL DEFAULT 'primary'
    CHECK (button_style IN ('primary', 'secondary', 'success', 'danger')),
  category_id TEXT,
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  access_role_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  mention_role_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  permission_mode TEXT NOT NULL DEFAULT 'access'
    CHECK (permission_mode IN ('access', 'access_mention')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ticket_types_questions_limit CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) <= 12),
  CONSTRAINT ticket_types_access_and_mention CHECK (
    permission_mode = 'access' OR
    (cardinality(access_role_ids) > 0 AND cardinality(mention_role_ids) > 0)
  ),
  FOREIGN KEY (guild_id, panel_id) REFERENCES ticket_panels (guild_id, panel_id) ON DELETE CASCADE,
  UNIQUE (panel_id, type_key)
);
CREATE INDEX IF NOT EXISTS ticket_types_panel_enabled_idx
  ON ticket_types (panel_id, enabled, sort_order);

CREATE TABLE IF NOT EXISTS ticket_sequences (
  guild_id TEXT PRIMARY KEY,
  next_ticket_number INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS panel_id UUID,
  ADD COLUMN IF NOT EXISTS ticket_type_id UUID,
  ADD COLUMN IF NOT EXISTS answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS close_reason TEXT,
  ADD COLUMN IF NOT EXISTS closed_by TEXT,
  ADD COLUMN IF NOT EXISTS opener_name TEXT;

CREATE INDEX IF NOT EXISTS tickets_panel_status_created_idx
  ON tickets (guild_id, panel_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_type_created_idx
  ON tickets (guild_id, ticket_type_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  guild_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ticket_events_ticket_created_idx
  ON ticket_events (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS ticket_transcripts (
  ticket_id BIGINT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  content TEXT NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ticket_transcripts_guild_created_idx
  ON ticket_transcripts (guild_id, created_at DESC);

ALTER TABLE ticket_panels
  ADD CONSTRAINT ticket_panels_color_range CHECK (color BETWEEN 0 AND 16777215);

CREATE TABLE IF NOT EXISTS ticket_drafts (
  draft_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  panel_id UUID NOT NULL,
  ticket_type_id UUID NOT NULL,
  user_id TEXT NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_page INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 minutes',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (guild_id, panel_id) REFERENCES ticket_panels (guild_id, panel_id) ON DELETE CASCADE,
  FOREIGN KEY (ticket_type_id) REFERENCES ticket_types (ticket_type_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ticket_drafts_expiry_idx ON ticket_drafts (expires_at);

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS control_message_id TEXT;

ALTER TABLE ticket_panels
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sync_error TEXT;

CREATE OR REPLACE FUNCTION touch_ticket_panel_updated_at()
RETURNS TRIGGER AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE ticket_panels SET updated_at = NOW() WHERE panel_id = OLD.panel_id;
    RETURN OLD;
  END IF;
  UPDATE ticket_panels SET updated_at = NOW() WHERE panel_id = NEW.panel_id;
  RETURN NEW;
END;
$function$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ticket_types_touch_panel ON ticket_types;
CREATE TRIGGER ticket_types_touch_panel
AFTER INSERT OR UPDATE OR DELETE ON ticket_types
FOR EACH ROW EXECUTE FUNCTION touch_ticket_panel_updated_at();
