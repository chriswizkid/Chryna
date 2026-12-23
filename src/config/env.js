const REQUIRED = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "MONGODB_URI"];

function loadEnv() {
  const missing = REQUIRED.filter((key) => !process.env[key]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`);
  }

  const ownerIds = (process.env.CHRYNA_OWNER_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (ownerIds.length !== 0 && ownerIds.length !== 3) {
    throw new Error("CHRYNA_OWNER_IDS must contain either zero or exactly three comma-separated Discord user IDs.");
  }

  if ((process.env.NODE_ENV || "development") === "production" && ownerIds.length !== 3) {
    throw new Error("Set exactly three CHRYNA_OWNER_IDS before starting Chryna in production.");
  }

  for (const id of ownerIds) {
    if (!/^\d{15,25}$/.test(id)) {
      throw new Error("Every CHRYNA_OWNER_IDS entry must be a valid Discord snowflake.");
    }
  }

  return Object.freeze({
    discordToken: process.env.DISCORD_TOKEN.trim(),
    discordClientId: process.env.DISCORD_CLIENT_ID.trim(),
    mongoUri: process.env.MONGODB_URI.trim(),
    mongoDbName: process.env.MONGODB_DB_NAME?.trim() || "chryna",
    ownerIds: Object.freeze(ownerIds),
    nodeEnv: process.env.NODE_ENV || "development",
    logLevel: process.env.LOG_LEVEL || "info"
  });
}

module.exports = { loadEnv };
