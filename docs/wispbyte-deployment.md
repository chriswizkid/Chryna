# Deploying Chryna on Wispbyte

Chryna runs as a persistent Node.js Discord bot on Wispbyte. Neon remains the PostgreSQL database; do not install a database inside the Wispbyte bot server.

## 1. Create the Wispbyte server

- Create one server for Chryna.
- Choose the **Node.js** Docker image.
- Select Node.js 20 or newer (Node.js 22 LTS is a good choice if offered).
- Chryna currently targets Node.js 20+.

Wispbyte's free tier is listed as 512 MB RAM and 1 GB disk. Keep an eye on the resource graph after startup; do not run a second copy of Chryna.

## 2. Upload the correct branch

Deploy the `neon-migration` branch from `https://github.com/chriswizkid/Chryna/tree/neon-migration`, not `main` yet.

Upload the repository contents into the server's working directory. Include `package.json`, `src/`, `migrations/`, and `scripts/`. Do not upload `.env`, `.env.local`, or any file containing credentials.

## 3. Configure Startup

In Wispbyte → your Chryna server → **Startup**:

- Startup command: `npm run migrate && npm start`
- Runtime image: Node.js 20+.
- Dependencies are declared in `package.json`; do not separately install global copies of discord.js or pg.

The migration command is safe to run on each restart: it uses a PostgreSQL advisory lock and skips migrations already recorded in `schema_migrations`. It needs the direct Neon connection string when available.

## 4. Add environment variables

Add these in Wispbyte → Startup → Environment Variables. Save each value in the panel; do not paste secrets into Discord, GitHub issues, or chat.

| Variable | Value |
| --- | --- |
| `DISCORD_TOKEN` | Bot token from the Discord Developer Portal |
| `DISCORD_CLIENT_ID` | Discord application ID |
| `DATABASE_URL` | Neon **pooled** connection string for the `neondb` database on the development branch during testing |
| `DATABASE_URL_UNPOOLED` | Neon **direct/unpooled** connection string for the same development branch |
| `CHRYNA_OWNER_IDS` | Exactly three comma-separated Discord user IDs |
| `NODE_ENV` | `production` |
| `LOG_LEVEL` | `info` |

Important:
- Use the Neon `neon-migration` development branch for testing. Do not point the bot at production while the migration branch is still being tested.
- Copy the connection strings from the same Neon branch and database. Do not mix a pooled URL from one branch with a direct URL from another.
- Keep Neon SSL enabled; do not set `PGSSLMODE=disable` on Wispbyte.
- `CHRYNA_OWNER_IDS` must contain exactly three valid Discord user IDs in production. Do not leave it blank.
- Never add these values to GitHub or commit an `.env` file.

## 5. Start and verify

Start the server from Wispbyte's Console and check the logs. A healthy startup should show messages similar to:

- PostgreSQL connection established.
- Acquired the single-instance PostgreSQL runtime lock.
- Logged in as the Chryna bot account.
- Registered the global slash commands.
- Initialised configuration for the connected servers.

Then verify:
1. Chryna appears online in Discord.
2. A basic command such as `/ping` responds.
3. The Wispbyte console has no repeated restart loop or out-of-memory message.
4. The website's bot status changes to online after the first heartbeat.

## 6. Important operating notes

- Run only one Chryna process. The PostgreSQL runtime lock is a second line of defence, not a reason to start duplicate copies.
- Wispbyte's free service requires a client-panel login at least once every 14 days, according to its current getting-started guide.
- If the server restarts, the startup command reapplies pending migrations and then starts the bot.
- The bot process and website process are separate. Wispbyte hosts the bot; the website can be deployed separately and reads shared data through server-side Neon access.
- Do not switch to the Neon production branch until we deliberately promote and verify the migrations and website integration.
