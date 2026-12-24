require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");

async function main() {
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL_UNPOOLED or DATABASE_URL before running migrations.");

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: "ChrynaMigrations",
    ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true }
  });

  const client = await pool.connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(773001234)");

    const appliedResult = await client.query("SELECT name FROM schema_migrations");
    const applied = new Set(appliedResult.rows.map((row) => row.name));
    const directory = path.join(__dirname, "..", "migrations");
    const files = fs.readdirSync(directory)
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
      .sort();

    for (const name of files) {
      if (applied.has(name)) {
        console.log("[Chryna] Already applied:", name);
        continue;
      }
      const sql = fs.readFileSync(path.join(directory, name), "utf8");
      console.log("[Chryna] Applying:", name);
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    }

    await client.query("COMMIT");
    console.log("[Chryna] Database migrations are up to date.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("[Chryna] Migration failed:", error);
  process.exitCode = 1;
});
