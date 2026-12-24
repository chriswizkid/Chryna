require("dotenv").config();

const { loadEnv } = require("./config/env");
const { connectDatabase, closeDatabase } = require("./database/postgres");
const { acquireRuntimeLock } = require("./services/runtime-lock");
const { createBotClient } = require("./bot/client");
const { startStatusPublisher } = require("./services/status-publisher");

async function main() {
  let client;
  let releaseRuntimeLock;
  let stopStatusPublisher;
  let shuttingDown = false;

  try {
    const config = loadEnv();
    await connectDatabase(config.databaseUrl);

    releaseRuntimeLock = await acquireRuntimeLock(async () => {
      console.error("[Chryna] Runtime lock lost; shutting down to avoid duplicate bot instances.");
      if (stopStatusPublisher) await stopStatusPublisher(false);
      if (client) client.destroy();
      await closeDatabase();
      process.exitCode = 1;
    });

    client = createBotClient();
    stopStatusPublisher = startStatusPublisher(client);
    const shutdown = async (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`[Chryna] Received ${signal}; shutting down gracefully.`);
      try {
        if (stopStatusPublisher) await stopStatusPublisher();
        client.destroy();
        if (releaseRuntimeLock) await releaseRuntimeLock();
        await closeDatabase();
        process.exitCode = 0;
      } catch (error) {
        console.error("[Chryna] Shutdown failed:", error);
        process.exitCode = 1;
      }
    };
    process.once("SIGINT", () => void shutdown("SIGINT"));
    process.once("SIGTERM", () => void shutdown("SIGTERM"));
    await client.login(config.discordToken);
  } catch (error) {
    console.error("[Chryna] Fatal startup error:", error);
    if (releaseRuntimeLock) await releaseRuntimeLock();
    await closeDatabase().catch(() => {});
    process.exitCode = 1;
  }
}
void main();
