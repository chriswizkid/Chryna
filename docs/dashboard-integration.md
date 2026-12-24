# Chryna dashboard ↔ bot data contract

The website and bot run as separate processes and share the same Neon PostgreSQL database. The website must access Neon only from Next.js server routes/actions. Never send the connection string, bot token, OAuth client secret, session key, or global owner IDs to browser code.

## Server authorization

For every server-specific request:

1. Read the authenticated Discord user from the server-side session.
2. Verify the selected `guild_id` is present in that user's Discord guild list.
3. Verify the user is the guild owner, has Administrator, or has Manage Server (Manage Guild) permission.
4. Verify Chryna is installed in the selected guild before exposing bot settings.
5. Scope every query and update by the exact `guild_id` from the authorized request. Never accept a guild ID as proof of authorization.

Global owners are the three IDs configured in `CHRYNA_OWNER_IDS` on the server. They are not inferred from Discord Administrator permissions.

## Live bot status

`bot_runtime_status` is a singleton row (`id = 1`). Treat Chryna as online only when `status = 'online'` and `last_heartbeat_at` is newer than 90 seconds. A stale heartbeat means offline even if the stored status still says online.

Fields: `bot_user_id`, `started_at`, `last_heartbeat_at`, `guild_count`, `total_members`.

## Per-server configuration

`guild_configs` is keyed by `guild_id`.

- `prefix`: command prefix.
- `modules`: JSON object. Category keys are `fun_social`, `moderation`, `member_management`, `utility`, and `server_settings`. A value of `false` disables that category; omitted keys remain enabled.
- `welcome`: `{ enabled, channelId, message }`.
- `goodbye`: `{ enabled, channelId, message }`.
- `invite_tracking`: `{ enabled }`.
- `audit_logs`: `{ enabled, channelId, events }`, where event keys are `messages`, `members`, `channels`, `roles`, and `bans`. Set an event key to `true` to enable that group.

The bot reads welcome/goodbye settings when a member joins or leaves, invite tracking settings before tracking, audit settings when events arrive, and module switches before command execution. Updates therefore affect bot behaviour without restarting it.

When writing a JSON setting, replace that JSON object as a whole and set `updated_at = NOW()`. Do not use Mongo-style dotted keys.

## Activity and analytics

- `command_usage`: one row per successful command dispatch attempt, scoped by `guild_id`.
- `bot_activity`: bot start/stop and guild join/leave events. `guild_id` can be null for global events.
- `staff_actions` and `warnings`: moderation history, always scoped by `guild_id`.

Example overview queries should aggregate only the selected guild's records. Use bounded time windows and limits for recent activity.

## Tickets and custom commands

`tickets` and `custom_commands` are schema foundations only. The live ticket workflow and website custom-command builder/executor have not been implemented yet. Do not present these tables as operational features until their services and UI are complete.
