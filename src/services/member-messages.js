const { getDatabase } = require("../database/postgres");

function applyTemplate(template, member, inviterId) {
  const guild = member.guild;
  const values = {
    user: member.toString(),
    username: member.user.username,
    userid: member.id,
    server: guild.name,
    numberofmembers: String(guild.memberCount || 0),
    servericon: guild.iconURL({ size: 256 }) || "",
    useravatar: member.user.displayAvatarURL({ size: 512 }),
    inviter: inviterId ? "<@" + inviterId + ">" : "Unknown inviter"
  };

  return String(template || "")
    .replace(/\{(user|username|userid|server|numberofmembers|servericon|useravatar|inviter)\}/gi, (match, key) => {
      const value = values[key.toLowerCase()];
      return value === undefined ? match : value;
    })
    .slice(0, 2000);
}

async function sendMemberMessage(member, type, inviterId = null) {
  const config = await getDatabase().collection("guild_configs").findOne(
    { guildId: member.guild.id },
    { projection: { [type]: 1 } }
  );
  const settings = config?.[type];
  if (!settings?.enabled || !settings.channelId) return;

  const fallback = type === "welcome"
    ? "Welcome {user} to **{server}**! You are member #{numberofmembers}."
    : "Goodbye **{username}**. We'll miss you!";
  const content = applyTemplate(settings.message || fallback, member, inviterId);
  const channel = await member.guild.channels.fetch(settings.channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.isSendable()) return;

  const allowedUsers = [member.id, ...(inviterId ? [inviterId] : [])];
  await channel.send({
    content,
    allowedMentions: { users: allowedUsers, parse: [] }
  }).catch((error) => {
    console.error("[Chryna] " + type + " message failed in " + member.guild.id + ":", error.message);
  });
}

module.exports = { sendMemberMessage, applyTemplate };
