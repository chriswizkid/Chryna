const { PermissionsBitField } = require("discord.js");
const { getPool } = require("../database/postgres");
const cooldowns = new Map();

function fillTemplate(template, message, args, prefix) {
  const values = {
    user: message.author.toString(),
    "user.id": message.author.id,
    "user.tag": message.author.tag,
    server: message.guild.name,
    "server.id": message.guild.id,
    memberCount: String(message.guild.memberCount),
    channel: message.channel.toString(),
    prefix,
    args: args.join(" ")
  };
  return String(template || "").replace(/\{([a-zA-Z.]+)\}/g, (match, key) =>
    Object.hasOwn(values, key) ? values[key] : match
  ).slice(0, 2000);
}

async function runCustomCommand(message, input, prefix) {
  const first = input.trim().split(/\s+/)[0] || "";
  if (!first) return false;
  const result = await getPool().query(
    "SELECT id,name,definition,enabled FROM custom_commands WHERE guild_id=$1 AND enabled=TRUE",
    [message.guild.id]
  );
  const rows = result.rows;
  const command = rows.find((row) => {
    const def = row.definition || {};
    const trigger = String(def.trigger || row.name || "").trim();
    if (!trigger) return false;
    return def.caseSensitive ? first === trigger : first.toLowerCase() === trigger.toLowerCase();
  });
  if (!command) return false;
  const definition = command.definition || {};
  const args = input.trim().split(/\s+/).slice(1);

  const requiredRoles = Array.isArray(definition.requiredRoleIds) ? definition.requiredRoleIds : [];
  const ignoredRoles = Array.isArray(definition.ignoredRoleIds) ? definition.ignoredRoleIds : [];
  if (requiredRoles.length && !requiredRoles.some((id) => message.member.roles.cache.has(id))) return true;
  if (ignoredRoles.some((id) => message.member.roles.cache.has(id))) return true;

  const cooldown = Math.max(0, Math.min(3600, Number(definition.cooldownSeconds) || 0));
  if (cooldown) {
    const key = command.id + ":" + message.author.id;
    const last = cooldowns.get(key) || 0;
    if (Date.now() - last < cooldown * 1000) return true;
    cooldowns.set(key, Date.now());
  }

  try {
    if (definition.action?.roleId && ["add_role","remove_role"].includes(definition.action.type)) {
      const role = await message.guild.roles.fetch(definition.action.roleId).catch(() => null);
      const bot = message.guild.members.me;
      if (!role || role.managed || role.id === message.guild.id ||
          !bot?.permissions.has(PermissionsBitField.Flags.ManageRoles) ||
          bot.roles.highest.comparePositionTo(role) <= 0) {
        throw new Error("Configured role is unavailable or above the bot's role.");
      }
      if (definition.action.type === "add_role") await message.member.roles.add(role, "Custom command: " + command.name);
      else await message.member.roles.remove(role, "Custom command: " + command.name);
    }

    const response = fillTemplate(definition.response, message, args, prefix);
    if (response) {
      const channel = message.channel;
      if (!channel?.isTextBased() || !channel.isSendable()) throw new Error("Response channel is unavailable.");
      await channel.send({ content: response, allowedMentions: { parse: [], users: [], roles: [], repliedUser: false } });
    }
    await getPool().query(
      "UPDATE custom_commands SET run_count=run_count+1,last_run_at=NOW(),last_error=NULL WHERE id=$1 AND guild_id=$2",
      [command.id, message.guild.id]
    );
  } catch (error) {
    await getPool().query(
      "UPDATE custom_commands SET last_error=$3 WHERE id=$1 AND guild_id=$2",
      [command.id, message.guild.id, String(error.message || "Execution failed").slice(0, 500)]
    ).catch(() => {});
    if (definition.outputErrorAsResponse) {
      const errorChannel = definition.redirectErrorChannelId
        ? await message.guild.channels.fetch(definition.redirectErrorChannelId).catch(() => null)
        : message.channel;
      if (errorChannel?.isTextBased() && errorChannel.isSendable()) {
        await errorChannel.send({ content: "That custom command could not be completed.", allowedMentions: { parse: [] } }).catch(() => {});
      }
    }
  }
  return true;
}

module.exports = { runCustomCommand };
