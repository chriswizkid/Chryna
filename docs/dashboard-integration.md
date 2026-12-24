# Chryna dashboard ↔ bot data contract

The website and bot are separate processes sharing the same Neon PostgreSQL database. The website accesses Neon only from Next.js server routes/actions. Never expose the database connection string, bot token, OAuth client secret, session key, or global owner IDs to browser code.

## Server authorization

For every server-specific request:

1. Read the authenticated Discord user from the server-side session.
2. Verify the selected guild_id is present in that user's Discord guild list.
3. Verify the user is the guild owner, has Administrator, or has Manage Server (Manage Guild) permission.
4. Verify Chryna is installed in the selected guild before exposing bot settings.
5. Scope every query and update by the exact authorized guild_id. Never accept a guild ID as proof of authorization.

Global owners are the three IDs configured in CHRYNA_OWNER_IDS on the server. They are not inferred from Discord Administrator permissions.

## Canonical module registry

The bot and website must use these exact module keys in guild_configs.modules:

| Command category | Module key |
|---|---|
| General | general |
| Fun & Social | fun_social |
| Moderation | moderation |
| Member Management | member_management |
| Utility | utility |
| Server Information | server_information |
| Server Management | server_management |
| Server Settings | server_settings |
| Tickets | tickets |

An omitted key means enabled. Explicit false disables that module. The bot maps command categories through the registry in src/bot/client.js; do not recreate category-to-key conversion independently in the website.

## Live bot status

bot_runtime_status is a singleton row (id = 1). Treat Chryna as online only when status = online and last_heartbeat_at is newer than 90 seconds. A stale heartbeat means offline even if the stored status still says online.

Fields: bot_user_id, started_at, last_heartbeat_at, guild_count, total_members.

## Per-server configuration

guild_configs is keyed by guild_id.

- prefix: command prefix.
- modules: JSON object using the canonical module registry above.
- welcome: { enabled, channelId, message }.
- goodbye: { enabled, channelId, message }.
- invite_tracking: { enabled }.
- audit_logs: { enabled, channelId, events }, where event keys are messages, members, channels, roles and bans.

Welcome/goodbye messages support these placeholders: {user}, {username}, {userid}, {server}, {numberofmembers}, {servericon}, {useravatar}, {inviter}. The bot reads these settings when members join or leave. Invite tracking is also read at event time. Audit settings are read when each supported event arrives. Updates take effect without restarting the bot.

When writing a JSON setting, replace the JSON object as a whole and set updated_at = NOW(). Do not use Mongo-style dotted keys.

## Tickets: shared engine contract

The active ticket engine uses ticket_panels, ticket_types, tickets, ticket_sequences, ticket_drafts, ticket_events and ticket_transcripts. Keep every query scoped by guild_id, including ticket IDs and panel IDs.

### Panel modes

- single: one entry button routed to the panel's first enabled ticket type.
- multiple: several buttons, one per enabled ticket type.
- selective: one dropdown listing enabled ticket types.

These are presentation modes over the same ticket_types and ticket lifecycle. They are not separate engines.

### Ticket type fields

A ticket type stores its label, description, optional emoji and button style, category_id, requirements JSON, questions JSON, access_role_ids, mention_role_ids, permission_mode, enabled state and sort order.

permission_mode is either access or access_mention. Access roles are granted channel visibility. In access_mention mode, the configured mention roles are additionally pinged when the ticket is created; mention roles do not independently grant access. There is deliberately no mention-only mode.

Questions are an array of up to 12 objects:
- label: displayed question text.
- style: short or paragraph.
- required: boolean.
- placeholder: optional short placeholder.
- maxLength: optional maximum response length (up to 1000).

Discord modals accept at most five inputs, so the bot collects 6–12 questions through sequential modal pages. Draft answers are persisted in ticket_drafts until completion or expiry.

Requirements are displayed before the user continues and must be acknowledged. Requirements that depend on external evidence (creator follower counts or competitive rank, for example) are reviewed by staff; the bot does not claim to independently verify those services.

### Ticket lifecycle

The bot supports create, claim, close-with-required-reason and staff delete; reopening is intentionally unsupported. Ticket configuration is website-only. Transcript generation is optional per panel. When enabled, closing captures up to the latest 5,000 channel messages (500,000-character storage cap), stores the transcript for authorised website logs, DMs a TXT file to the closer and posts it to the configured existing or bot-created private transcript channel. Destination mode is existing, create or none. Transcript content and both delivered Discord file messages are automatically removed after 7 days; cleanup runs every 6 hours and retries Discord message deletion if permissions or API availability temporarily prevent it. The website retains an expired transcript record in ticket history but cannot download its content after expiry. When disabled, no transcript is generated or delivered. The bot adds a notice when the message limit is reached.

The website must be able to create/edit multiple panels and types by writing the same tables. Whenever panel settings change, set that panel's updated_at = NOW() so the bot's synchronizer applies the changes. Inserts, updates and deletes to ticket_types automatically touch the parent panel through the ticket_types_touch_panel trigger. If panel_channel_id changes, clear panel_message_id so the bot creates a message in the new channel; the old message should be manually removed or clearly marked as retired. The bot records panel sync errors in ticket_panels.sync_error and successful sync time in last_synced_at.

For a panel, configure:
- guild_id, name, mode, panel_channel_id, log_channel_id;
- title, description, color, settings;
- each ticket type's category, eligibility requirements, questions, access roles, mention roles and permission mode.

The ticket list UI should read tickets joined to ticket_types and panels, show status/assignee/opened/closed dates, and use ticket_events for its activity timeline. Transcript access should read ticket_transcripts server-side and enforce the same staff authorization as the ticket channel.

## Moderation and staff permissions

Discord commands independently validate Discord permissions and role hierarchy. Website actions must independently validate the user's current guild permissions and must never rely on the dashboard UI hiding a button. Suggested website permission gates:
- Moderate Members: warn, timeout, remove timeout.
- Kick Members: kick.
- Ban Members: ban and unban.
- Manage Roles: role assignment, subject to hierarchy.
- Manage Channels: channel lock/slowmode and ticket staff actions.
- Manage Server: moderation analytics, server configuration and feature settings.

The bot remains the final authority for actions against Discord. The website must report Discord API failures rather than showing a false success.

## Activity and analytics

- command_usage: command dispatch records, scoped by guild_id.
- bot_activity: bot start/stop and guild join/leave events; guild_id can be null for global events.
- staff_actions and warnings: moderation history, scoped by guild_id.
- invite_events: identified inviter/member records with join and leave timestamps.
- audit_logs: delivery settings for the five supported event groups.

AFK state, deleted-message cache, edited-message cache and invite snapshots are currently in memory. Do not present these as durable historical records.

## Features not yet implemented in the audited bot snapshot

The current bot code does not contain active implementations for AutoMod, XP/levels, reaction roles, giveaways, suggestions, starboard, auto-roles, scheduled messages, webhook execution or server-stat counters. Tables such as webhook_records and custom_commands are foundations only. Do not show controls for these as operational until bot services, persistence, permission checks and runtime tests exist.

## Website completeness rule

A website control is implemented only when it:
- reads and writes the same guild-scoped Neon data as the bot;
- validates the signed-in Discord user and current server permissions server-side;
- is enforced by the bot's runtime behaviour or invokes shared service logic;
- reports failures instead of merely saving cosmetic state.

Read-only Discord actions should have a website view when practical. Destructive or privileged actions retain Discord permission and role-hierarchy checks. Global owner-only controls remain separate from per-server Administrator/Manage Server access.
