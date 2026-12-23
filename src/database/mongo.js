const { MongoClient } = require("mongodb");

let client;
let database;

async function connectDatabase(uri, databaseName) {
  if (database) return database;

  client = new MongoClient(uri, {
    maxPoolSize: 20,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 10000,
    appName: "ChrynaBot"
  });

  await client.connect();
  database = client.db(databaseName);

  await Promise.all([
    database.collection("guild_configs").createIndex({ guildId: 1 }, { unique: true }),
    database.collection("runtime_locks").createIndex({ leaseUntil: 1 }, { expireAfterSeconds: 0 }),
    database.collection("invite_events").createIndex({ guildId: 1, memberId: 1 }, { unique: true }),
    database.collection("tickets").createIndex({ guildId: 1, ticketNumber: 1 }),
    database.collection("webhook_records").createIndex({ guildId: 1, webhookId: 1 }, { unique: true }),
    database.collection("audit_configs").createIndex({ guildId: 1 }, { unique: true }),
    database.collection("warnings").createIndex({ guildId: 1, userId: 1, createdAt: 1 }),
    database.collection("staff_actions").createIndex({ guildId: 1, moderatorId: 1, createdAt: -1 }),
    database.collection("command_usage").createIndex({ guildId: 1, commandName: 1 }),
    database.collection("custom_commands").createIndex({ guildId: 1, name: 1 }, { unique: true })
  ]);

  return database;
}

function getDatabase() {
  if (!database) throw new Error("Database has not been connected.");
  return database;
}

async function closeDatabase() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
}

module.exports = { connectDatabase, getDatabase, closeDatabase };
