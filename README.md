# Chryna Bot

Chryna is a multi-server Discord bot. This repository contains the bot runtime; the website dashboard will be built separately and connected to the bot through authenticated backend APIs after the bot features are complete.

## Requirements

- Node.js 20 or newer
- A Discord application and bot token
- A MongoDB database

## Local setup

1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Fill in the Discord token, application client ID, and MongoDB URI.
5. Add exactly three comma-separated Discord user IDs to `CHRYNA_OWNER_IDS` before production deployment.
6. In the Discord Developer Portal, enable the privileged Server Members and Message Content intents.
7. Invite the bot with the permissions needed by the features you enable. Invite tracking needs the bot to be able to fetch server invites (Manage Server permission).
8. Run `npm run check`, then `npm start`.

The default prefix is `-`. Prefix settings are stored separately for each server.

Never commit `.env`, bot tokens, webhook tokens, encryption keys, or database credentials.

## Current bot modules

- Fun & Social: Truth, Dare, Truth or Dare, Would You Rather, Never Have I Ever, random prompts, Kiss, Hug, Slap, Ship, and Coinflip. External prompts are requested as PG and filtered; safe local prompts are used if the provider is unavailable.
- Moderation: warn, unwarn, warnings, mute/timeout, unmute/untimeout, kick, ban, unban, and staff activity summaries.
- Member Management: role assignment, nickname changes, member profile and role information.
- Utility: AFK, server information, slowmode, channel lock/unlock, purge, deleted-message snipe, and edited-message history.
- Server Settings: per-server prefix, welcome channel and goodbye channel.
- Invite Tracking: per-server invite snapshots and inviter statistics where Discord permissions allow invite fetching.

## Architecture

- `src/config`: validated environment configuration.
- `src/database`: MongoDB connection and persistence.
- `src/bot`: Discord client and command registry.
- `src/commands`: modular built-in command groups.
- `src/services`: invite tracking, welcome/goodbye delivery, message history, AFK and runtime lock.
- `src/api`: reserved for the authenticated website-to-bot API.

Guild configuration and records are always scoped by Discord guild ID. A server's settings or records must never leak into another server.

A MongoDB lease prevents multiple copies of the same bot runtime from running at once. GitHub Actions runs a JavaScript syntax check on every push and pull request.

## Remaining build stages

The bot migration is still in progress. Ticket panels and ticket lifecycle, webhook management and scheduling, configurable audit logs, and the authenticated website API still need to be implemented and tested before the website dashboard is connected.

## Migration policy

Reusable features from the previous project are being rebuilt in modular form. 3ST-specific branding, IDs, server restrictions, level roles and commands, Blehhh and related role effects, the old custom-command executor, and the old user-report feature are not part of Chryna. The source project and its data are not modified or copied into this repository.
