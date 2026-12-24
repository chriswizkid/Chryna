const { Events, PermissionsBitField } = require("discord.js");
const { getPool } = require("../database/postgres");

const settingsCache = new Map();

async function getRoleSettings(guildId) {
  const now = Date.now();
  const cached = settingsCache.get(guildId);
  if (cached && now - cached.at < 10000) return cached.value;
  const result = await getPool().query(
    "SELECT role_automation,role_manager_ids FROM guild_configs WHERE guild_id=$1 LIMIT 1",
    [guildId]
  );
  const value = {
    automation: result.rows[0]?.role_automation || {},
    managers: Array.isArray(result.rows[0]?.role_manager_ids) ? result.rows[0].role_manager_ids : []
  };
  settingsCache.set(guildId, { value, at: now });
  return value;
}

async function assignConfiguredRole(member, roleId, reason) {
  if (!roleId || !member?.guild?.members?.me) return false;
  const role = await member.guild.roles.fetch(roleId).catch(() => null);
  const bot = member.guild.members.me;
  if (!role || role.managed || role.id === member.guild.id ||
      !bot.permissions.has(PermissionsBitField.Flags.ManageRoles) ||
      bot.roles.highest.comparePositionTo(role) <= 0) return false;
  if (member.roles.cache.has(role.id)) return true;
  await member.roles.add(role, reason).catch(() => null);
  return member.roles.cache.has(role.id) || Boolean(await member.roles.fetch().then((roles) => roles.has(role.id)).catch(() => false));
}

async function handleBoostMessage(message) {
  const boostTypes = new Set([8]);
  if (!message.guild || !boostTypes.has(message.type) || !message.author || message.author.bot) return;
  const announcedCount = Math.max(1, Math.min(20, Number.parseInt(String(message.content || "").trim(), 10) || 1));
  const result = await getPool().query(
    "INSERT INTO member_boost_events (guild_id,user_id,boost_count,last_boost_at) VALUES ($1,$2,$3,NOW()) " +
    "ON CONFLICT (guild_id,user_id) DO UPDATE SET boost_count=member_boost_events.boost_count+EXCLUDED.boost_count,last_boost_at=NOW() " +
    "RETURNING boost_count",
    [message.guild.id, message.author.id, announcedCount]
  );
  const count = Number(result.rows[0]?.boost_count || 0);
  const settings = await getRoleSettings(message.guild.id);
  const member = await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return;
  if (count >= 1 && settings.automation.boostRoleId) {
    await assignConfiguredRole(member, settings.automation.boostRoleId, "Server boost milestone");
  }
  if (count >= 2 && settings.automation.secondBoostRoleId) {
    await assignConfiguredRole(member, settings.automation.secondBoostRoleId, "Second server boost milestone");
  }
}

function attachRoleAutomation(client) {
  client.on(Events.GuildMemberAdd, (member) => {
    void (async () => {
      const settings = await getRoleSettings(member.guild.id);
      await assignConfiguredRole(member, settings.automation.joinRoleId, "Automatic role for joining the server");
      if (member.premiumSince) {
        await assignConfiguredRole(member, settings.automation.boostRoleId, "Member joined while boosting the server");
      }
    })().catch((error) => console.error("[Chryna] Join role assignment failed:", error.message));
  });
  client.on(Events.MessageCreate, (message) => {
    void handleBoostMessage(message).catch((error) => console.error("[Chryna] Boost role assignment failed:", error.message));
  });
  client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
    if (!oldMember.premiumSince && newMember.premiumSince) {
      void (async () => {
        const settings = await getRoleSettings(newMember.guild.id);
        await assignConfiguredRole(newMember, settings.automation.boostRoleId, "Member started boosting the server");
      })().catch((error) => console.error("[Chryna] Boost role update failed:", error.message));
    }
  });
  const invalidate = (guildId) => settingsCache.delete(guildId);
  client.roleAutomationCache = { invalidate };
}

async function isRoleManager(guildId, userId) {
  const settings = await getRoleSettings(guildId);
  return settings.managers.includes(userId);
}

module.exports = { attachRoleAutomation, isRoleManager };
