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
| Website-only ticket configuration | In progress | Discord configuration commands are removed; website builder and API remain blocked on website source. |
| Discord ticket panel display and interaction | Implemented but not tested | Bot displays and operates panels configured through the website. |
| Optional transcript generation and delivery | Implemented but not tested | Migration 005 and bot delivery path added: closer DM, existing/create/none destination and private auto-created channel. Website controls and logs still pending. |
| Seven-day transcript retention | Implemented but not tested | Migration 006 adds expiry metadata; bot removes stored content and delivered Discord messages after seven days, retrying failed Discord deletions. Apply and test on dev DB before staging. |





| Ticket claim, close reason, staff delete | Implemented but not tested | Reopen is intentionally not supported. |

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
| Optional transcript schema (migration 005) | Implemented but not tested | Adds per-panel transcript enablement, destination mode/channel and file metadata; must be applied and verified on dev branch. |
| Transcript retention schema (migration 006) | Implemented but not tested | Adds seven-day expiry, expiry state and Discord delivery message references; must be applied and verified on dev branch. |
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
| JavaScript syntax and slash-command registry CI | Completed and tested | GitHub Actions syntax and slash-command registry validation; latest website-only configuration validator is pending. |
| Unit/integration tests | Not started | Add behaviour tests beyond syntax checking. |
| Private support server staging | Blocked by user action | Staging server exists; updated bot still needs to be deployed there by the operator. |
| Live Discord ticket flow | Not started | Test panel publish, all modes, questions, roles, claim, close, optional transcript delivery and delete. No reopen. |
| Wispbyte Node.js 22 runtime | Implemented but not tested | Existing deployment should remain unchanged until staging validation. |
| Production deployment | Not started | Requires staging pass and explicit operator action. |

## Current priority order

1. Verify optional transcript delivery and seven-day automatic retention, including migration 006 and retry behaviour.
2. Add automated tests for ticket permissions and lifecycle (without reopen).
3. Audit and integrate the actual Next.js website source once available.
4. Complete staging validation on the private support server.
5. Only then prepare production deployment.
