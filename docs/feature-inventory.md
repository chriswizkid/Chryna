# Chryna feature inventory

Audited against `neon-migration` on 2026-12-24. This is a code inventory, not a roadmap or a claim that unimplemented features exist.

## Command inventory

The bot registers 42 global slash commands and also exposes prefix commands where the command framework supports them.

| Area | Commands | Current website need | Current implementation status |
|---|---|---|---|
| Core | `ping`, `help` | Overview, command catalogue | Implemented in Discord; website overview is separate/incomplete |
| Fun & Social | `truth`, `dare`, `tod`, `wyr`, `nhie`, `random`, `kiss`, `hug`, `slap`, `coinflip`, `ship` | Command catalogue and per-server module toggle; no substantial settings | Discord commands only; no persistent per-guild settings |
| Moderation | `warn`, `warnings`, `unwarn`, `mute`, `unmute`, `kick`, `ban`, `unban`, `modcheck` | Moderation actions, warning history, staff action history, permission guidance | Actions and history exist; website moderation UI not implemented |
| Invites | `invites` | Invite analytics and member/inviter history | Tracking and command exist; website analytics not implemented |
| Member Management | `nick`, `clearnick`, `role`, `checkuser` | Member lookup and role/nickname actions, with hierarchy checks | Discord commands only; no website member-management UI |
| Server Settings | `setwelcome`, `setgoodbye`, `prefix` | Welcome/goodbye editor and prefix setting | Persistent settings and event delivery exist; website UI not in this repo |
| Server Information | `serverinfo`, `roleinfo` | Read-only server/role information | Discord commands only |
| Server Management | `slowmode`, `lock`, `unlock` | Channel management controls, gated by Manage Channels | Discord commands only |
| Utility | `afk`, `purge`, `snipe`, `cs`, `es`, `ces` | AFK visibility where practical; message-history tools should remain permission-gated and ephemeral/limited | AFK and message caches are in-memory; purge and history commands are Discord-only |
| Tickets | Website ticket builder; Discord panel interactions only | Full visual ticket builder and live ticket manager | Multi-panel bot engine is implemented on neon-migration; Discord configuration commands are intentionally removed. Website UI, automated behaviour tests and live Discord validation remain pending |

## Event and service inventory

| Event / service | Behaviour | Persistent settings/data | Website surface |
|---|---|---|---|
| `MessageCreate` | Prefix command dispatch; AFK notice on mentions | `guild_configs.prefix`, `modules`, `command_usage`; AFK state is in memory | Command/module settings and usage analytics |
| `GuildMemberAdd` | Invite attribution, welcome message, member audit event | `invite_events`, `guild_configs.invite_tracking`, `welcome`, `audit_logs` | Welcome editor, invite analytics, audit settings |
| `GuildMemberRemove` | Invite departure update, goodbye message, member audit event | Same as above | Goodbye editor, invite analytics, audit settings |
| `InviteCreate` / `InviteDelete` | Maintains invite-use snapshots | In-memory snapshot; member attribution in `invite_events` | Invite analytics; explain attribution limits |
| `MessageDelete` / `MessageUpdate` | Per-channel snipe/edit cache and optional audit events | Message cache is in memory; audit destination/settings in `guild_configs.audit_logs` | Logging configuration; no durable message-content archive |
| `GuildMemberUpdate` | Logs nickname and role changes | `guild_configs.audit_logs` | Logging event toggles |
| `ChannelCreate` / `ChannelDelete` | Logs channel creation/deletion | `guild_configs.audit_logs` | Logging event toggles |
| `RoleCreate` / `RoleDelete` | Logs role creation/deletion | `guild_configs.audit_logs` | Logging event toggles |
| `GuildBanAdd` / `GuildBanRemove` | Logs ban/unban events | `guild_configs.audit_logs` | Logging event toggles |
| Ticket `interactionCreate` | Opens, claims, closes with reason and staff-deletes tickets; collects multi-page questions and stores optional transcripts/events | `ticket_panels`, `ticket_types`, `tickets`, `ticket_sequences`, `ticket_drafts`, `ticket_events`, `ticket_transcripts` | Ticket builder, ticket list, staff activity and transcript manager |

## Configuration and persistence currently present

- `guild_configs`: prefix, module switches, welcome, goodbye, invite tracking, audit logs.
- `invite_events`: per-guild member invite attribution, join/leave timestamps.
- `warnings`, `staff_actions`: moderation records.
- `command_usage`: command usage events.
- `bot_runtime_status`, `bot_activity`: runtime heartbeat and bot lifecycle activity.
- `ticket_configs`, `tickets`: legacy compatibility for existing basic ticket panels and ticket records.
- `ticket_panels`, `ticket_types`, `ticket_sequences`, `ticket_drafts`, `ticket_events`, `ticket_transcripts`: shared multi-panel ticket engine.
- `webhook_records`, `audit_configs`, `custom_commands`: schema foundations only; no corresponding active webhook/custom-command feature service or command was found in this code snapshot.

## Important implementation findings

1. The active code snapshot does **not** contain AutoMod, levels/XP, reaction roles, giveaways, suggestions, starboard, auto-roles, scheduled messages, webhook execution, server-stat counters, or a general staff-tools module. These must not be shown as working dashboard controls until the bot-side implementation and persistence exist.
2. `guild_configs` stores `welcome`, `goodbye`, `invite_tracking`, and `audit_logs` JSONB. Runtime code accesses these through the PostgreSQL compatibility adapter as camelCase properties.
3. The audit logger supports five event groups: messages, members, channels, roles, and bans. Each group is independently enabled through `audit_logs.events`.
4. AFK state, deleted-message cache, edited-message cache, invite snapshots, and truth/dare cooldowns are in process memory; they are not durable database-backed settings.
5. The module gate derives keys mechanically from command category strings. Categories such as `Fun & Social`, `Server Information`, `Server Management`, and `Tickets` therefore produce different keys. The existing dashboard integration doc's short list of module keys is incomplete and must be replaced by a canonical module registry shared by bot and website.
6. Moderation and member-management actions rely on Discord permissions and role hierarchy. The website must perform server-side permission checks and the bot must independently validate permissions before executing Discord actions.
7. The ticket engine on neon-migration supports single/multiple/selective panels, per-type categories and requirements, up to 12 questions collected in five-field modal pages, Access or Access+Mention role modes, claim/close-with-reason/staff-delete actions (no reopen), ticket event history and optional TXT transcripts. All ticket configuration is website-only; Discord only renders panels and handles member/staff ticket operations. Transcript settings include generation on/off and an existing/create-one-for-me/none destination; enabled transcripts are DM'd to the closer, posted to the configured channel and stored for authorised website logs. Transcript content and delivered Discord messages are automatically deleted after seven days; the website keeps an expired history entry without the transcript contents. CI validates syntax and slash-command registration; database-backed behaviour tests, website builder and live Discord end-to-end validation remain pending.
8. The website source is not part of this bot repository snapshot. The website audit must be completed against its actual source before claiming full website coverage. The existing local dashboard was previously reported as a separate local Next.js project; it needs to be added to an accessible GitHub repository or supplied as project files before its routes, components, and server actions can be exhaustively audited.

## Website coverage rule

A dashboard control is considered implemented only when it:
- reads and writes the same guild-scoped Neon configuration as the bot;
- validates the signed-in Discord user and server permissions on the server;
- is enforced by the bot's runtime behaviour (or calls the same service logic);
- reports errors and Discord-side failures rather than merely saving cosmetic state.

Read-only Discord actions should have a dashboard view when practical. Destructive or privileged actions must retain Discord permission and role-hierarchy checks. Global owner-only controls remain separate from per-server Administrator/Manage Server access.
