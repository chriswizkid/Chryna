const { Pool } = require("pg");

let pool;

const TABLES = Object.freeze({
  guild_configs: {
    table: "guild_configs",
    keys: ["guildId"],
    fields: {
      guildId: "guild_id", prefix: "prefix", modules: "modules",
      welcome: "welcome", goodbye: "goodbye", inviteTracking: "invite_tracking",
      auditLogs: "audit_logs", createdAt: "created_at", updatedAt: "updated_at"
    },
    json: new Set(["modules", "welcome", "goodbye", "inviteTracking", "auditLogs"])
  },
  invite_events: {
    table: "invite_events",
    keys: ["guildId", "memberId"],
    fields: {
      guildId: "guild_id", memberId: "member_id", inviterId: "inviter_id",
      isBot: "is_bot", joinedAt: "joined_at", leftAt: "left_at"
    },
    json: new Set()
  },
  warnings: {
    table: "warnings",
    keys: ["id"],
    fields: {
      _id: "id", id: "id", guildId: "guild_id", userId: "user_id",
      moderatorId: "moderator_id", reason: "reason", createdAt: "created_at"
    },
    json: new Set()
  },
  staff_actions: {
    table: "staff_actions",
    keys: ["id"],
    fields: {
      _id: "id", id: "id", guildId: "guild_id", moderatorId: "moderator_id",
      targetId: "target_id", action: "action", reason: "reason", createdAt: "created_at"
    },
    json: new Set()
  },
  command_usage: {
    table: "command_usage",
    keys: ["id"],
    fields: {
      _id: "id", id: "id", guildId: "guild_id", commandName: "command_name",
      userId: "user_id", channelId: "channel_id", usedAt: "used_at"
    },
    json: new Set()
  }
});

function getPool() {
  if (!pool) throw new Error("PostgreSQL has not been connected.");
  return pool;
}

async function connectDatabase(connectionString) {
  if (pool) return pool;
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  pool = new Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX || 8),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    application_name: "ChrynaBot",
    ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true }
  });
  pool.on("error", (error) => console.error("[Chryna] PostgreSQL pool error:", error));
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
  } finally {
    client.release();
  }
  return pool;
}

async function closeDatabase() {
  if (pool) await pool.end();
  pool = undefined;
}

function definition(name) {
  const value = TABLES[name];
  if (!value) throw new Error(`Unsupported database collection: ${name}`);
  return value;
}

function column(def, field) {
  const result = def.fields[field];
  if (!result) throw new Error(`Unsupported field "${field}" for ${def.table}`);
  return result;
}

function encodeValue(def, field, value) {
  return def.json.has(field) && value !== null ? JSON.stringify(value) : value;
}

function decodeRow(def, row) {
  if (!row) return null;
  const reverse = Object.fromEntries(Object.entries(def.fields).map(([key, value]) => [value, key]));
  const output = {};
  for (const [key, value] of Object.entries(row)) {
    const property = reverse[key] || key;
    if (property === "id") output._id = value;
    else output[property] = value;
  }
  return output;
}

function buildWhere(def, filter = {}, values = []) {
  const clauses = [];
  for (const [field, value] of Object.entries(filter)) {
    if (value === null) {
      clauses.push(column(def, field) + " IS NULL");
    } else {
      values.push(encodeValue(def, field, value));
      clauses.push(column(def, field) + " = $" + values.length);
    }
  }
  return clauses.length ? " WHERE " + clauses.join(" AND ") : "";
}

class Query {
  constructor(def, filter) {
    this.def = def;
    this.filter = filter || {};
    this.sortSpec = null;
    this.rowLimit = null;
  }
  sort(spec) { this.sortSpec = spec; return this; }
  limit(value) { this.rowLimit = Math.max(0, Math.min(5000, Number(value) || 0)); return this; }
  async toArray() {
    const values = [];
    let sql = "SELECT * FROM " + this.def.table + buildWhere(this.def, this.filter, values);
    if (this.sortSpec) {
      const order = Object.entries(this.sortSpec).map(([field, direction]) =>
        column(this.def, field) + (Number(direction) < 0 ? " DESC" : " ASC")
      );
      if (order.length) sql += " ORDER BY " + order.join(", ");
    }
    if (this.rowLimit !== null) sql += " LIMIT " + this.rowLimit;
    const result = await getPool().query(sql, values);
    return result.rows.map((row) => decodeRow(this.def, row));
  }
}

class Collection {
  constructor(name) { this.def = definition(name); }
  find(filter = {}) { return new Query(this.def, filter); }
  async findOne(filter = {}, options = {}) {
    const values = [];
    let select = "*";
    if (options.projection) {
      const fields = Object.keys(options.projection).filter((field) => options.projection[field]);
      if (fields.length) select = fields.map((field) => column(this.def, field)).join(", ");
    }
    const result = await getPool().query(
      "SELECT " + select + " FROM " + this.def.table + buildWhere(this.def, filter, values) + " LIMIT 1",
      values
    );
    return decodeRow(this.def, result.rows[0]);
  }
  async insertOne(document) {
    const entries = Object.entries(document);
    const names = entries.map(([field]) => column(this.def, field));
    const values = entries.map(([field, value]) => encodeValue(this.def, field, value));
    const placeholders = values.map((_, index) => "$" + (index + 1));
    const result = await getPool().query(
      "INSERT INTO " + this.def.table + " (" + names.join(", ") + ") VALUES (" + placeholders.join(", ") + ") RETURNING *",
      values
    );
    const row = decodeRow(this.def, result.rows[0]);
    return { acknowledged: true, insertedId: row?._id ?? row?.id };
  }
  async updateOne(filter, update, options = {}) {
    const set = { ...(update.$set || {}) };
    const insert = options.upsert ? (update.$setOnInsert || {}) : {};
    const values = [];
    const where = buildWhere(this.def, filter, values);
    const assignments = Object.entries(set).map(([field, value]) => {
      values.push(encodeValue(this.def, field, value));
      return column(this.def, field) + " = $" + values.length;
    });
    if (this.def.table === "guild_configs" && Object.keys(set).length > 0 && !Object.hasOwn(set, "updatedAt")) {
      assignments.push("updated_at = NOW()");
    }
    if (assignments.length) {
      const result = await getPool().query(
        "UPDATE " + this.def.table + " SET " + assignments.join(", ") + where + " RETURNING 1",
        values
      );
      if (result.rowCount) return { matchedCount: result.rowCount, modifiedCount: result.rowCount, upsertedId: null };
    } else if (!options.upsert) {
      const result = await getPool().query("SELECT 1 FROM " + this.def.table + where + " LIMIT 1", values);
      return { matchedCount: result.rowCount, modifiedCount: 0, upsertedId: null };
    }
    if (!options.upsert) return { matchedCount: 0, modifiedCount: 0, upsertedId: null };

    const document = { ...filter, ...insert, ...set };
    const fields = Object.keys(document);
    const params = fields.map((field) => encodeValue(this.def, field, document[field]));
    const cols = fields.map((field) => column(this.def, field));
    const placeholders = params.map((_, index) => "$" + (index + 1));
    const conflict = this.def.keys.map((field) => column(this.def, field)).join(", ");
    const updateFields = Object.keys(set);
    const conflictAction = updateFields.length
      ? "DO UPDATE SET " + updateFields.map((field) => column(this.def, field) + " = EXCLUDED." + column(this.def, field)).join(", ")
      : "DO NOTHING";
    const result = await getPool().query(
      "INSERT INTO " + this.def.table + " (" + cols.join(", ") + ") VALUES (" + placeholders.join(", ") +
      ") ON CONFLICT (" + conflict + ") " + conflictAction + " RETURNING 1",
      params
    );
    return { matchedCount: 0, modifiedCount: 0, upsertedId: result.rowCount ? true : null };
  }
  async deleteOne(filter) {
    const values = [];
    const where = buildWhere(this.def, filter, values);
    const result = await getPool().query(
      "DELETE FROM " + this.def.table + " WHERE ctid = (SELECT ctid FROM " + this.def.table + where + " LIMIT 1)",
      values
    );
    return { deletedCount: result.rowCount };
  }
  async deleteMany(filter) {
    const values = [];
    const result = await getPool().query(
      "DELETE FROM " + this.def.table + buildWhere(this.def, filter, values),
      values
    );
    return { deletedCount: result.rowCount };
  }
}

function getDatabase() {
  return { collection: (name) => new Collection(name) };
}

module.exports = { connectDatabase, getDatabase, closeDatabase, getPool };
