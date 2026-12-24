# Chryna Bot

Chryna is a public, multi-server Discord bot. Each server's configuration and activity is isolated by its Discord guild ID. The bot runtime is a persistent Node.js process; the companion Next.js website runs separately and will use the same Neon PostgreSQL database through server-side APIs.

## Requirements

- Node.js 20 or newer
- A Discord application and bot token
- A Neon PostgreSQL database

## Hosting on Wispbyte

See [docs/wispbyte-deployment.md](docs/wispbyte-deployment.md) for the Node.js image, startup command, environment variables, Neon branch selection, and verification steps.

## Local setup

1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `DATABASE_URL`. Use the Neon pooled connection string for the running bot. Set `DATABASE_URL_UNPOOLED` to the direct connection string if you plan to run migrations.
5. Set exactly three comma-separated Discord user IDs in `CHRYNA_OWNER_IDS` before production deployment.
6. In the Discord Developer Portal, enable the privileged Server Members and Message Content intents.
7. Invite Chryna with the permissions required by the features you enable. Invite tracking requires permission to fetch server invites (Manage Server).
8. Run `npm run migrate` once to apply pending SQL migrations, then `npm run check` and `npm start`.

The default prefix is `-`. Prefix settings are stored separately for each server.

Never commit `.env`, bot tokens, OAuth secrets, webhook tokens, encryption keys, or database credentials. The website must use its own server-side environment variables and must never expose these values to the browser.

## Current bot modules

- Fun & Social: Truth, Dare, Truth or Dare, Would You Rather, Never Have I Ever, random prompts, Kiss, Hug, Slap, Ship, and Coinflip. External prompts are requested as PG and filtered; safe local prompts are used if the provider is unavailable.
- Moderation: warn, unwarn, warnings, mute/timeout, unmute/untimeout, kick, ban, unban, and staff activity summaries.
- Member Management: role assignment, nickname changes, member profile and role information.
- Utility: AFK, server information, slowmode, channel lock/unlock, purge, deleted-message snipe, and edited-message history.
- Server Settings: per-server prefix, welcome channel, and goodbye channel.
- Invite Tracking: per-server invite snapshots and inviter statistics where Discord permissions allow invite fetching.

## Architecture

- `src/config`: validated environment configuration.
- `src/database/postgres.js`: Neon/PostgreSQL connection and persistence adapter.
- `src/bot`: Discord client and command registry.
- `src/commands`: modular built-in command groups.
- `src/services`: invite tracking, welcome/goodbye delivery, message history, AFK, runtime lock, dashboard heartbeat/activity publishing, and configurable audit logging.
- `migrations`: versioned PostgreSQL schema migrations.

Guild configuration and records are always scoped by Discord guild ID. A server's settings or records must never leak into another server. The runtime uses a PostgreSQL lease so a second bot process cannot start alongside the active instance. The bot reads feature switches from the `guild_configs.modules` JSON object using category keys such as `fun_social`, `moderation`, `member_management`, `utility`, and `server_settings`; an omitted key remains enabled. Audit settings are read from `guild_configs.audit_logs` as `{ enabled, channelId, events }`, with event groups `messages`, `members`, `channels`, `roles`, and `bans`.

## Development status

The Neon migration is being developed on the `neon-migration` GitHub branch and a separate Neon development branch. The bot now publishes a heartbeat, server count, member count, and recent start/stop or guild-join/leave activity to Neon for the dashboard to consume. The migration has not been applied to production. No MongoDB data has been copied. The ticket lifecycle, webhook management/scheduling, configurable audit logs, and authenticated website API still require implementation and end-to-end testing before release.

## Migration policy

Reusable features from the previous project are being rebuilt in modular form. 3ST-specific branding, IDs, server restrictions, level roles and commands, Blehhh and related role effects, the old custom-command executor, and the old user-report feature are not part of Chryna. The source project and its data are not modified or copied into this repository.
