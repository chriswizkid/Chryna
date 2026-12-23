require("dotenv").config();

const { loadEnv } = require("./config/env");
const { connectDatabase, closeDatabase } = require("./database/mongo");
const { createBotClient } = require("./bot/client");

async function main() {
  const config = loadEnv();
  await connectDatabase(config.mongoUri, config.mongoDbName);

  const client = createBotClient();
  await client.login(config.discordToken);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Chryna] Received ${signal}; shutting down gracefully.`);

    try {
      client.destroy();
      await closeDatabase();
      process.exitCode = 0;
    } catch (error) {
      console.error("[Chryna] Shutdown failed:", error);
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error("[Chryna] Fatal startup error:", error);
  process.exitCode = 1;
});
