const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { getDatabase } = require("../database/mongo");

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

async function getTarget(context, optionName = "member") {
  if (context.interaction) {
    const member = context.interaction.options.getMember(optionName);
    if (member?.user) return member;
    const user = context.interaction.options.getUser(optionName);
    return user ? context.guild.members.fetch(user.id).catch(() => null) : null;
  }
  const user = context.message.mentions.users.first();
  return user ? context.guild.members.fetch(user.id).catch(() => null) : null;
}

async function getActor(context) {
  return context.message?.member ||
    context.guild.members.fetch(context.user.id).catch(() => null);
}

function hasPermission(context, permission) {
  return context.interaction
    ? Boolean(context.interaction.memberPermissions?.has(permission))
    : Boolean(context.message.member?.permissions?.has(permission));
}

function canActorModerate(actor, target, guild) {
  if (!actor || !target || actor.id === target.id || target.id === guild.ownerId) return false;
  return actor.id === guild.ownerId ||
    actor.roles.highest.comparePositionTo(target.roles.highest) > 0;
}

function canBotModerate(target, guild) {
  const bot = guild.members.me;
  return Boolean(bot && target.id !== guild.ownerId &&
    bot.roles.highest.comparePositionTo(target.roles.highest) > 0);
}

function parseDuration(value) {
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?)(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit.startsWith("s") ? 1000 :
    unit.startsWith("m") ? 60000 :
      unit.startsWith("h") ? 3600000 : 86400000;
  const valueMs = Math.floor(amount * multiplier);
  return Number.isFinite(valueMs) ? valueMs : null;
}

function formatDuration(ms) {
  const units = [["d", 86400000], ["h", 3600000], ["m", 60000], ["s", 1000]];
  let remaining = ms;
  const parts = [];
  for (const item of units) {
    const count = Math.floor(remaining / item[1]);
    if (count) {
      parts.push(count + item[0]);
      remaining -= count * item[1];
    }
  }
  return parts.join(" ") || "0s";
}

function getReason(context, removeDuration = false) {
  if (context.interaction) return (context.interaction.options.getString("reason") || "").trim();
  return (context.args || [])
    .filter((part) => !/^<@!?\d+>$/.test(part))
    .filter((part) => !removeDuration || parseDuration(part) === null)
    .join(" ")
    .trim();
}

async function respond(context, payload) {
  if (context.interaction) {
    return context.reply(typeof payload === "string"
      ? { content: payload, ephemeral: true }
      : { ...payload, ephemeral: true });
  }
  return context.reply(payload);
}

async function requireTarget(context) {
  const target = await getTarget(context);
  if (!target) {
    await respond(context, "Mention a server member or select one in the command options.");
    return null;
  }
  const actor = await getActor(context);
  if (!canActorModerate(actor, target, context.guild)) {
    await respond(context, "You cannot moderate that member because of Discord's role hierarchy.");
    return null;
  }
  return target;
}

async function recordAction(context, action, targetId, reason) {
  await getDatabase().collection("staff_actions").insertOne({
    guildId: context.guild.id,
    moderatorId: context.user.id,
    targetId,
    action,
    reason: String(reason || "").slice(0, 512),
    createdAt: new Date()
  });
}

function registerModerationCommands(registerCommand) {
  registerCommand({
    name: "warn",
    description: "Issue a warning to a server member.",
    category: "Moderation",
    configureSlash: (builder) => builder
      .addUserOption((o) => o.setName("member").setDescription("Member to warn").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the warning").setMaxLength(512)),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ModerateMembers)) return respond(context, "You need the Moderate Members permission.");
      const target = await requireTarget(context);
      if (!target) return;
      const reason = getReason(context) || "No reason provided";
      await getDatabase().collection("warnings").insertOne({
        guildId: context.guild.id,
        userId: target.id,
        moderatorId: context.user.id,
        reason: reason.slice(0, 512),
        createdAt: new Date()
      });
      await recordAction(context, "warn", target.id, reason);
      await target.send("You received a warning in " + context.guild.name + ". Reason: " + reason).catch(() => {});
      return respond(context, "⚠️ " + target.user.tag + " was warned. Reason: " + reason);
    }
  });

  registerCommand({
    name: "warnings",
    aliases: ["warns"],
    description: "View a member's warning history.",
    category: "Moderation",
    configureSlash: (builder) => builder.addUserOption((o) =>
      o.setName("member").setDescription("Member whose warnings to view").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ModerateMembers)) return respond(context, "You need the Moderate Members permission.");
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const records = await getDatabase().collection("warnings")
        .find({ guildId: context.guild.id, userId: target.id })
        .sort({ createdAt: 1 }).limit(25).toArray();
      if (!records.length) return respond(context, target.user.tag + " has no recorded warnings.");

      const lines = records.map((record, index) =>
        "**" + (index + 1) + ".** " + String(record.reason || "No reason provided").slice(0, 350) +
        " • <@!" + record.moderatorId + "> • <t:" +
        Math.floor(record.createdAt.getTime() / 1000) + ":R>"
      );
      const embed = new EmbedBuilder().setColor(0xE0A13A)
        .setTitle("Warnings — " + target.user.tag)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: "Showing " + records.length + " warning(s)" });
      return respond(context, { embeds: [embed] });
    }
  });

  registerCommand({
    name: "unwarn",
    description: "Remove a member's warning by number, or remove all warnings.",
    category: "Moderation",
    configureSlash: (builder) => builder
      .addUserOption((o) => o.setName("member").setDescription("Member whose warning to remove").setRequired(true))
      .addStringOption((o) => o.setName("number").setDescription("Warning number or all").setRequired(true).setMaxLength(10)),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ModerateMembers)) return respond(context, "You need the Moderate Members permission.");
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const selection = context.interaction
        ? context.interaction.options.getString("number")
        : (context.args || []).find((part) => /^\d+$|^all$/i.test(part));
      if (!selection) return respond(context, "Enter a warning number or all.");
      const collection = getDatabase().collection("warnings");
      const filter = { guildId: context.guild.id, userId: target.id };

      if (String(selection).toLowerCase() === "all") {
        const result = await collection.deleteMany(filter);
        return respond(context, "Removed " + result.deletedCount + " warning(s) from " + target.user.tag + ".");
      }

      const number = Number(selection);
      if (!Number.isInteger(number) || number < 1) return respond(context, "Warning number must be a positive whole number.");
      const records = await collection.find(filter).sort({ createdAt: 1 }).toArray();
      const selected = records[number - 1];
      if (!selected) return respond(context, "That warning number does not exist.");
      await collection.deleteOne({ _id: selected._id, ...filter });
      return respond(context, "Removed warning #" + number + " from " + target.user.tag + ".");
    }
  });

  registerCommand({
    name: "mute",
    aliases: ["timeout"],
    description: "Timeout a member for a specified duration.",
    category: "Moderation",
    configureSlash: (builder) => builder
      .addUserOption((o) => o.setName("member").setDescription("Member to timeout").setRequired(true))
      .addStringOption((o) => o.setName("duration").setDescription("Duration, such as 10m or 2h").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the timeout").setMaxLength(512)),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ModerateMembers)) return respond(context, "You need the Moderate Members permission.");
      const target = await requireTarget(context);
      if (!target) return;
      if (!canBotModerate(target, context.guild)) return respond(context, "I cannot timeout that member because of my role hierarchy.");
      const durationText = context.interaction
        ? context.interaction.options.getString("duration")
        : (context.args || []).find((part) => parseDuration(part) !== null);
      const duration = parseDuration(durationText);
      if (!duration || duration < 1000 || duration > MAX_TIMEOUT_MS) return respond(context, "Choose a duration between 1 second and 28 days, such as 10m.");
      const reason = getReason(context, true) || "No reason provided";
      await target.timeout(duration, reason.slice(0, 512));
      await recordAction(context, "timeout", target.id, reason);
      await target.send("You were timed out in " + context.guild.name + " for " + formatDuration(duration) + ". Reason: " + reason).catch(() => {});
      return respond(context, "🔇 " + target.user.tag + " was timed out for " + formatDuration(duration) + ".");
    }
  });

  registerCommand({
    name: "unmute",
    aliases: ["untimeout"],
    description: "Remove a member's active timeout.",
    category: "Moderation",
    configureSlash: (builder) => builder.addUserOption((o) =>
      o.setName("member").setDescription("Member whose timeout to remove").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ModerateMembers)) return respond(context, "You need the Moderate Members permission.");
      const target = await requireTarget(context);
      if (!target) return;
      if (!canBotModerate(target, context.guild)) return respond(context, "I cannot remove that timeout because of my role hierarchy.");
      await target.timeout(null, "Timeout removed by " + context.user.tag);
      await recordAction(context, "untimeout", target.id, "Timeout removed");
      return respond(context, "🔊 Removed " + target.user.tag + "'s timeout.");
    }
  });

  for (const action of ["kick", "ban"]) {
    const permission = action === "kick"
      ? PermissionsBitField.Flags.KickMembers
      : PermissionsBitField.Flags.BanMembers;

    registerCommand({
      name: action,
      description: action === "kick" ? "Kick a member from this server." : "Ban a member from this server.",
      category: "Moderation",
      configureSlash: (builder) => builder
        .addUserOption((o) => o.setName("member").setDescription("Member to " + action).setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("Reason for this action").setMaxLength(512)),
      execute: async (context) => {
        if (!hasPermission(context, permission)) return respond(context, "You need the " + (action === "kick" ? "Kick Members" : "Ban Members") + " permission.");
        const target = await requireTarget(context);
        if (!target) return;
        if (!canBotModerate(target, context.guild)) return respond(context, "I cannot " + action + " that member because of my role hierarchy.");
        const reason = getReason(context) || "No reason provided";
        await target.send("You were " + (action === "kick" ? "kicked from " : "banned from ") + context.guild.name + ". Reason: " + reason).catch(() => {});
        if (action === "kick") await target.kick(reason.slice(0, 512));
        else await target.ban({ reason: reason.slice(0, 512) });
        await recordAction(context, action, target.id, reason);
        return respond(context, (action === "kick" ? "👢 " : "🔨 ") + target.user.tag + " was " + action + "ed. Reason: " + reason);
      }
    });
  }

  registerCommand({
    name: "unban",
    description: "Unban a user by their Discord user ID.",
    category: "Moderation",
    configureSlash: (builder) => builder.addStringOption((o) =>
      o.setName("user_id").setDescription("Discord user ID").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.BanMembers)) return respond(context, "You need the Ban Members permission.");
      const id = context.interaction
        ? context.interaction.options.getString("user_id")
        : (context.args || []).find((part) => /^\d{15,25}$/.test(part));
      if (!/^\d{15,25}$/.test(id || "")) return respond(context, "Enter a valid Discord user ID.");
      const banned = await context.guild.bans.fetch(id).catch(() => null);
      if (!banned) return respond(context, "That user is not currently banned.");
      await context.guild.members.unban(id, "Unbanned by " + context.user.tag);
      await recordAction(context, "unban", id, "Unbanned");
      return respond(context, "✅ Unbanned " + banned.user.tag + ".");
    }
  });

  registerCommand({
    name: "modcheck",
    description: "View recorded moderation activity for a staff member.",
    category: "Moderation",
    configureSlash: (builder) => builder.addUserOption((o) =>
      o.setName("staff").setDescription("Staff member to inspect").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageGuild)) return respond(context, "You need Manage Server permission to view staff moderation statistics.");
      const staff = context.interaction
        ? context.interaction.options.getUser("staff")
        : context.message.mentions.users.first();
      if (!staff) return respond(context, "Select or mention a staff member.");
      const records = await getDatabase().collection("staff_actions")
        .find({ guildId: context.guild.id, moderatorId: staff.id })
        .sort({ createdAt: -1 }).limit(100).toArray();
      const counts = records.reduce((result, item) => {
        result[item.action] = (result[item.action] || 0) + 1;
        return result;
      }, {});
      const recent = records.slice(0, 8).map((item) =>
        "• **" + item.action + "** <@!" + item.targetId + "> — <t:" +
        Math.floor(item.createdAt.getTime() / 1000) + ":R>"
      );
      const embed = new EmbedBuilder().setColor(0x8174F2)
        .setTitle("Staff Activity — " + staff.username)
        .addFields(
          { name: "Warnings", value: String(counts.warn || 0), inline: true },
          { name: "Timeouts", value: String((counts.timeout || 0) + (counts.untimeout || 0)), inline: true },
          { name: "Kicks", value: String(counts.kick || 0), inline: true },
          { name: "Bans", value: String((counts.ban || 0) + (counts.unban || 0)), inline: true },
          { name: "Recorded actions", value: String(records.length), inline: true },
          { name: "Recent actions", value: recent.join("\n").slice(0, 1024) || "No recorded actions.", inline: false }
        )
        .setTimestamp();
      return respond(context, { embeds: [embed] });
    }
  });
}

module.exports = registerModerationCommands;
