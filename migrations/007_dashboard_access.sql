-- Global dashboard roles and owner-controlled settings.
-- The three global owners remain in CHRYNA_OWNER_IDS and are never stored in the browser.

CREATE TABLE IF NOT EXISTS dashboard_administrators (
  user_id TEXT PRIMARY KEY,
  granted_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bot_management_access (
  user_id TEXT PRIMARY KEY,
  granted_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hosting_access (
  user_id TEXT PRIMARY KEY,
  granted_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dashboard_settings (
  setting_key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS dashboard_administrators_granted_by_idx
  ON dashboard_administrators (granted_by);
CREATE INDEX IF NOT EXISTS bot_management_access_granted_by_idx
  ON bot_management_access (granted_by);
CREATE INDEX IF NOT EXISTS hosting_access_granted_by_idx
  ON hosting_access (granted_by);
