# Chryna Bot

Chryna is a multi-server Discord bot. This repository contains the bot runtime; the website dashboard will be built separately and connected through authenticated backend APIs after the bot foundation is stable.

## Requirements

- Node.js 20 or newer
- A Discord application and bot token
- A MongoDB database

## Local setup

1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Fill in the Discord token, application client ID, MongoDB URI, and the three Chryna owner IDs.
5. Invite the bot with the permissions and intents required by the enabled features.
6. Run `npm start`.

Never commit `.env`, bot tokens, webhook tokens, or database credentials.

## Architecture

- `src/config`: validated environment configuration.
- `src/database`: MongoDB connection and persistence.
- `src/bot`: Discord client and event wiring.
- `src/commands`: built-in command modules.
- `src/services`: reusable feature services.
- `src/api`: authenticated website integration, to be added after the bot core.

Guild configuration and records must always be scoped by Discord guild ID. A server's settings or records must never leak into another server.

## Migration policy

The bot is being rebuilt from reusable features in the previous project. 3ST-specific branding, IDs, role systems, server restrictions, the old custom-command executor, and the old user-report feature are not part of Chryna.

Features approved for migration include invite tracking, tickets, welcome/goodbye, audit logging, webhook management and scheduling, Truth or Dare, Never Have I Ever, Kiss and other general reaction features. Features will be migrated and tested in stages; this initial commit is the foundation, not the completed migration.
