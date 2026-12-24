# Chryna development checklist

Last reviewed: 2026-12-24  
Active development branch: `neon-migration`  
Production deployment: intentionally unchanged during staging work.

Status meanings:
- **Completed and tested** — implementation and the relevant test have both passed.
- **Implemented but not tested** — code/schema exists, but the relevant runtime or end-to-end test has not passed.
- **In progress** — actively being implemented.
- **Not started** — no working implementation.
- **Blocked by user action** — requires a repository, credential, external approval, or manual action unavailable to the developer.

## Discord bot

| Requirement | Status | Notes |
|---|---|---|
| Existing core, fun/social, moderation, invites, member management, utility, server settings | Implemented but not tested | Existing commands retained; regression testing required. |
| Shared multi-panel ticket engine | Implemented but not tested | Single, multiple and selective render modes; lifecycle and transcripts need live Discord validation. |
| Discord ticket panel setup | Implemented but not tested | `/ticket-setup` supports mode, channel, category, support role, title and description. |
| List panels | Implemented but not tested | `/ticket-panels` shows IDs and sync errors. |
| Add ticket types | Implemented but not tested | `/ticket-type-add` supports category, access role, Access or Access+Mention. |
| Add up to 12 questions | Implemented but not tested | `/ticket-question-add`; forms paginate in groups of five. |
| Configure type requirements | Implemented but not tested | `/ticket-type-requirements`. |
| Enable/disable panels and types | Implemented but not tested | `/ticket-panel-toggle`, `/ticket-type-toggle`. |
| Configure transcript log channel | Implemented but not tested | `/ticket-panel-logs`. |
| Ticket claim, close reason, reopen, staff delete, transcript | Implemented but not tested | Requires Discord end-to-end tests and permission checks. |
| Per-type edit/delete/reorder/emoji/button style management | Not started | Must be available through bot and dashboard. |
| Ticket manager/list/activity UI | Not started | Website work. |
| Complete Discord feature regression pass | Not started | Do not deploy to public production until passed. |

## Website

| Requirement | Status | Notes |
|---|---|---|
| Discord OAuth login | Implemented but not tested | Previously reported working locally; source audit still required. |
| Server selection and authorization | Implemented but not tested | Must verify server-side owner/Admin/Manage Server and bot-installed checks on every request. |
| Overview and runtime status | Not started | Must use heartbeat freshness, not stale online state. |
| Commands and module settings | Not started | Must use canonical module registry. |
| Moderation and member management | Not started | Server-side Discord permission and role hierarchy enforcement required. |
| Ticket builder (three modes) | Not started | Must use the same ticket tables and sync contract. |
| Ticket list, actions, event timeline, transcripts | Not started | Must enforce staff authorization server-side. |
| Welcome/goodbye, invites, audit logs, utility | Not started | Must map only to active bot capabilities. |
| Owner panel and global bot management | Not started | Three owner IDs server-side only. |
| Full website-to-bot feature parity | Not started | No cosmetic-only controls. |
| Website source repository access | Blocked by user action | Website source is not in the Chryna bot repository; provide its repo or project ZIP for direct work. |

## Backend and API

| Requirement | Status | Notes |
|---|---|---|
| Shared Neon PostgreSQL connection | Implemented but not tested | Dev branch configured for bot; website server-side connection still needs source audit. |
| Guild-scoped API authorization | Not started | Every read/write must verify session, guild membership/permissions, bot presence and guild_id scope. |
| Ticket CRUD API | Not started | Must validate all fields and update panel timestamps. |
| Discord action API | Not started | Bot remains final authority; report Discord API failures. |
| Runtime heartbeat and activity APIs | Implemented but not tested | Verify stale-heartbeat handling. |
| Error handling and audit trail | In progress | Ticket events exist; API-wide consistency remains. |

## Neon database

| Requirement | Status | Notes |
|---|---|---|
| Migrations 001–004 on development branch | Completed and tested | Applied and table/constraint/trigger presence verified. |
| Production branch isolation | Completed and tested | Production branch has not been modified. |
| Ticket sequences and collision handling | Completed and tested | SQL behaviour checked against dev database. |
| Ticket admin SQL statement validation | Completed and tested | EXPLAIN verified panel/type/question update statements against the development schema without modifying data. |
| Ticket panel/type synchronization trigger | Completed and tested | Parent panel timestamp updates on type insert/update/delete. |
| Website data contract | Implemented but not tested | Documented in `docs/dashboard-integration.md`; live website integration pending. |
| Production migration/release | Not started | Do not migrate production until staging and backup checks pass. |

## Discord OAuth and security

| Requirement | Status | Notes |
|---|---|---|
| Discord OAuth flow | Implemented but not tested | Previously reported local login; verify callback, state and session security from actual website source. |
| Three global owners | Implemented but not tested | Configured through server-side `CHRYNA_OWNER_IDS`; never expose IDs in frontend. |
| Per-guild permission checks | In progress | Bot command checks exist; website route/action checks require audit. |
| Secrets kept server-side | In progress | Verify all routes, logs and build output. |
| Role hierarchy and destructive-action checks | Implemented but not tested | Must be tested across bot and website. |

## Bot ↔ website synchronization

| Requirement | Status | Notes |
|---|---|---|
| Shared ticket tables | Implemented but not tested | Bot engine uses Neon tables; website source integration pending. |
| Panel auto-sync | Implemented but not tested | Bot synchronizer polls every 15 seconds and records errors. |
| Type changes touch parent panel | Completed and tested | Database trigger verified. |
| Panel channel move handling | Implemented but not tested | Clear message ID to create a new panel message; retire old message. |
| Feature settings take effect without restart | Implemented but not tested | Verify each setting against live bot behaviour. |

## Testing and deployment

| Requirement | Status | Notes |
|---|---|---|
| JavaScript syntax and slash-command registry CI | Completed and tested | GitHub Actions run 101 passed syntax and slash-command registry validation, including required ticket admin commands. |
| Unit/integration tests | Not started | Add behaviour tests beyond syntax checking. |
| Private support server staging | Blocked by user action | Staging server exists; updated bot still needs to be deployed there by the operator. |
| Live Discord ticket flow | Not started | Test panel publish, all modes, questions, roles, claim, close, transcript, reopen and delete. |
| Wispbyte Node.js 22 runtime | Implemented but not tested | Existing deployment should remain unchanged until staging validation. |
| Production deployment | Not started | Requires staging pass and explicit operator action. |

## Current priority order

1. Finish Discord ticket type administration and validate command definitions.
2. Add automated tests for ticket configuration, permissions and state transitions.
3. Audit and integrate the actual Next.js website source once available.
4. Complete staging validation on the private support server.
5. Only then prepare production deployment.
