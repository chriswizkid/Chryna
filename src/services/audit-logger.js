const { EmbedBuilder, Events } = require("discord.js");
const { getDatabase } = require("../database/postgres");

const EVENT_GROUPS = Object.freeze({
  messages: "Messages",
  members: "Members",
  channels: "Channels",
  roles: "Roles",
  bans: "Bans"
});

async function getAuditSettings(guildId) {
  const config = await getDatabase().collection("guild_configs").findOne({ guildId });
  return config?.auditLogs || null;
}

async function sendAudit(guild, group, title, description, fields = []) {
  try {
    const settings = await getAuditSettings(guild.id);
    if (!settings?.enabled || settings.events?.[group] !== true || !settings.channelId) return;
    const channel = await guild.channels.fetch(settings.channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.isSendable()) return;

    const embed = new EmbedBuilder()
      .setColor(0x8174F2)
      .setTitle(title.slice(0, 256))
      .setDescription(String(description || "No additional details.").slice(0, 4000))
      .addFields(fields.slice(0, 20).map((field) => ({
        name: String(field.name).slice(0, 256),
        value: String(field.value || "—").slice(0, 1024),
        inline: Boolean(field.inline)
      })))
      .setFooter({ text: "Chryna Audit Logs • " + EVENT_GROUPS[group] })
      .setTimestamp();

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error("[Chryna] Audit log delivery failed in " + guild.id + ":", error.message);
  }
}

function attachAuditLogger(client) {
  client.on(Events.MessageDelete, (message) => {
    void (async () => {
      if (message.partial) message = await message.fetch().catch(() => message);
      if (!message.guild) return;
      await sendAudit(
        message.guild, "messages", "Message deleted",
        "A message was deleted in " + message.channel,
        [
          { name: "Author", value: message.author ? message.author.tag + " (" + message.author.id + ")" : "Unknown" },
          { name: "Channel", value: "<#" + message.channel.id + ">", inline: true },
          { name: "Content", value: message.content?.slice(0, 1000) || "No cached text content" }
        ]
      );
    })().catch((error) => console.error("[Chryna] Message delete audit failed:", error.message));
  });

  client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
    void (async () => {
      if (oldMessage.partial) oldMessage = await oldMessage.fetch().catch(() => oldMessage);
      if (newMessage.partial) newMessage = await newMessage.fetch().catch(() => newMessage);
      if (!newMessage.guild || oldMessage.content === newMessage.content) return;
      await sendAudit(
        newMessage.guild, "messages", "Message edited",
        "A message was edited in " + newMessage.channel,
        [
          { name: "Author", value: newMessage.author ? newMessage.author.tag + " (" + newMessage.author.id + ")" : "Unknown" },
          { name: "Before", value: oldMessage.content?.slice(0, 1000) || "No cached text content" },
          { name: "After", value: newMessage.content?.slice(0, 1000) || "No text content" }
        ]
      );
    })().catch((error) => console.error("[Chryna] Message update audit failed:", error.message));
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void sendAudit(member.guild, "members", "Member joined", member.user.tag + " joined the server.", [
      { name: "Member", value: member.user.tag + " (" + member.id + ")" }
    ]);
  });

  client.on(Events.GuildMemberRemove, (member) => {
    void sendAudit(member.guild, "members", "Member left", (member.user?.tag || member.id) + " left the server.", [
      { name: "Member ID", value: member.id }
    ]);
  });

  client.on(Events.GuildMemberUpdate, (before, after) => {
    const fields = [];
    if (before.nickname !== after.nickname) {
      fields.push({ name: "Nickname", value: (before.nickname || before.user.username) + " → " + (after.nickname || after.user.username) });
    }
    const beforeRoles = new Set(before.roles.cache.keys());
    const afterRoles = new Set(after.roles.cache.keys());
    const added = [...afterRoles].filter((id) => !beforeRoles.has(id));
    const removed = [...beforeRoles].filter((id) => !afterRoles.has(id));
    if (added.length) fields.push({ name: "Roles added", value: added.map((id) => "<@&" + id + ">").join(", ") });
    if (removed.length) fields.push({ name: "Roles removed", value: removed.map((id) => "<@&" + id + ">").join(", ") });
    if (fields.length) {
      void sendAudit(after.guild, "members", "Member updated", after.user.tag + " was updated.", fields);
    }
  });

  client.on(Events.ChannelCreate, (channel) => {
    if (channel.guild) void sendAudit(channel.guild, "channels", "Channel created", channel.name + " was created.", [
      { name: "Channel", value: channel.toString() },
      { name: "Type", value: String(channel.type), inline: true }
    ]);
  });

  client.on(Events.ChannelDelete, (channel) => {
    if (channel.guild) void sendAudit(channel.guild, "channels", "Channel deleted", channel.name + " was deleted.", [
      { name: "Channel ID", value: channel.id }
    ]);
  });

  client.on(Events.RoleCreate, (role) => {
    void sendAudit(role.guild, "roles", "Role created", role.name + " was created.", [
      { name: "Role", value: role.toString() }
    ]);
  });

  client.on(Events.RoleDelete, (role) => {
    void sendAudit(role.guild, "roles", "Role deleted", role.name + " was deleted.", [
      { name: "Role ID", value: role.id }
    ]);
  });

  client.on(Events.GuildBanAdd, (ban) => {
    void sendAudit(ban.guild, "bans", "Member banned", ban.user.tag + " was banned.", [
      { name: "User", value: ban.user.tag + " (" + ban.user.id + ")" },
      { name: "Reason", value: ban.reason || "No reason provided" }
    ]);
  });

  client.on(Events.GuildBanRemove, (ban) => {
    void sendAudit(ban.guild, "bans", "Member unbanned", ban.user.tag + " was unbanned.", [
      { name: "User", value: ban.user.tag + " (" + ban.user.id + ")" }
    ]);
  });
}

module.exports = { attachAuditLogger, sendAudit };
