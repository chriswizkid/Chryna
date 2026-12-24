const { randomUUID } = require("node:crypto");
const { Events } = require("discord.js");
const { getPool } = require("../database/postgres");

const HEARTBEAT_INTERVAL_MS = 20_000;
const instanceId = randomUUID();

function getCounts(client) {
  const guilds = [...client.guilds.cache.values()];
  return {
    guildCount: guilds.length,
    totalMembers: guilds.reduce((sum, guild) => sum + (guild.memberCount || 0), 0)
  };
}

async function publish(client, status = "online") {
  const userId = client.user?.id;
  if (!userId && status === "online") return;
  const { guildCount, totalMembers } = getCounts(client);
  await getPool().query(
    `INSERT INTO bot_runtime_status
       (id, instance_id, status, bot_user_id, started_at, last_heartbeat_at, guild_count, total_members, updated_at)
     VALUES (1, $1, $2, $3, CASE WHEN $2 = 'online' THEN NOW() ELSE NULL END, NOW(), $4, $5, NOW())
     ON CONFLICT (id) DO UPDATE SET
       instance_id = EXCLUDED.instance_id,
       status = EXCLUDED.status,
       bot_user_id = EXCLUDED.bot_user_id,
       started_at = CASE
         WHEN bot_runtime_status.instance_id = EXCLUDED.instance_id
           THEN COALESCE(bot_runtime_status.started_at, NOW())
         ELSE EXCLUDED.started_at
       END,
       last_heartbeat_at = NOW(),
       guild_count = EXCLUDED.guild_count,
       total_members = EXCLUDED.total_members,
       updated_at = NOW()`,
    [instanceId, status, userId || null, guildCount, totalMembers]
  );
}

async function recordActivity(guildId, eventType, payload = {}) {
  await getPool().query(
    "INSERT INTO bot_activity (guild_id, event_type, payload) VALUES ($1, $2, $3::jsonb)",
    [guildId || null, eventType, JSON.stringify(payload)]
  );
}

function startStatusPublisher(client) {
  const heartbeat = setInterval(() => {
    void publish(client).catch((error) =>
      console.error("[Chryna] Status heartbeat failed:", error.message)
    );
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  client.once(Events.ClientReady, (readyClient) => {
    void publish(readyClient).catch((error) =>
      console.error("[Chryna] Initial status publish failed:", error.message)
    );
    void recordActivity(null, "bot_started", { botUserId: readyClient.user.id }).catch((error) =>
      console.error("[Chryna] Startup activity write failed:", error.message)
    );
  });

  client.on(Events.GuildCreate, (guild) => {
    void Promise.all([
      publish(client),
      recordActivity(guild.id, "bot_joined_guild", { guildName: guild.name })
    ]).catch((error) => console.error("[Chryna] Guild join status update failed:", error.message));
  });

  client.on(Events.GuildDelete, (guild) => {
    void Promise.all([
      publish(client),
      recordActivity(guild.id, "bot_left_guild", { guildName: guild.name })
    ]).catch((error) => console.error("[Chryna] Guild leave status update failed:", error.message));
  });

  return async function stopStatusPublisher(markOffline = true) {
    clearInterval(heartbeat);
    if (!markOffline) return;
    await publish(client, "offline").catch((error) =>
      console.error("[Chryna] Could not mark bot offline:", error.message)
    );
    await recordActivity(null, "bot_stopped").catch((error) =>
      console.error("[Chryna] Shutdown activity write failed:", error.message)
    );
  };
}

module.exports = { startStatusPublisher, recordActivity };
