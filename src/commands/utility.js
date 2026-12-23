const {
  EmbedBuilder,
  PermissionsBitField,
  ChannelType
} = require("discord.js");
const { deletedMessages, editedMessages, afkUsers } = require("../services/message-cache");

function hasPermission(context, permission) {
  return context.interaction
    ? Boolean(context.interaction.memberPermissions?.has(permission))
    : Boolean(context.message.member?.permissions?.has(permission));
}

function channelOf(context) {
  return context.interaction ? context.interaction.channel : context.message.channel;
}

async function respond(context, payload) {
  return context.interaction
    ? context.reply(typeof payload === "string"
      ? { content: payload, ephemeral: true }
      : { ...payload, ephemeral: true })
    : context.reply(payload);
}

function parseDuration(value) {
  if (/^off$/i.test(String(value || ""))) return 0;
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?)(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit.startsWith("s") ? 1 : unit.startsWith("m") ? 60 : 3600;
  const seconds = Math.floor(amount * multiplier);
  return Number.isFinite(seconds) ? seconds : null;
}

function getRole(context) {
  if (context.interaction) return context.interaction.options.getRole("role");
  const mentioned = context.message.mentions.roles.first();
  if (mentioned) return mentioned;
  const id = (context.args || []).find((part) => /^\d{15,25}$/.test(part));
  if (id) return context.guild.roles.cache.get(id) || null;
  const name = (context.args || []).join(" ").trim().toLowerCase();
  return name ? context.guild.roles.cache.find((role) => role.name.toLowerCase() === name) || null : null;
}

function registerUtilityCommands(registerCommand) {
  registerCommand({
    name: "serverinfo",
    description: "View information about this Discord server.",
    category: "Server Information",
    execute: async (context) => {
      const guild = context.guild;
      const owner = await guild.fetchOwner().catch(() => null);
      const embed = new EmbedBuilder()
        .setColor(0x8174F2)
        .setTitle(guild.name)
        .setThumbnail(guild.iconURL({ size: 512 }))
        .addFields(
          { name: "Owner", value: owner ? owner.user.tag : "Unknown", inline: true },
          { name: "Members", value: String(guild.memberCount || 0), inline: true },
          { name: "Channels", value: String(guild.channels.cache.size), inline: true },
          { name: "Roles", value: String(guild.roles.cache.size), inline: true },
          { name: "Boosts", value: String(guild.premiumSubscriptionCount || 0), inline: true },
          { name: "Created", value: "<t:" + Math.floor(guild.createdTimestamp / 1000) + ":F>", inline: false }
        )
        .setFooter({ text: "Server ID: " + guild.id });
      return respond(context, { embeds: [embed] });
    }
  });

  registerCommand({
    name: "roleinfo",
    aliases: ["ri"],
    description: "View a role's information and permissions.",
    category: "Server Information",
    configureSlash: (builder) => builder.addRoleOption((option) =>
      option.setName("role").setDescription("Role to inspect").setRequired(true)
    ),
    execute: async (context) => {
      const role = getRole(context);
      if (!role) return respond(context, "Select or mention a role, or provide its exact name or ID.");
      const ordered = [...context.guild.roles.cache.values()].sort((a, b) => b.position - a.position);
      const position = ordered.findIndex((item) => item.id === role.id) + 1;
      const permissions = role.permissions.toArray().map((value) =>
        value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")
      );
      const left = permissions.filter((_, index) => index % 2 === 0).join("\n") || "No permissions";
      const right = permissions.filter((_, index) => index % 2 === 1).join("\n") || "No permissions";
      const embed = new EmbedBuilder()
        .setColor(role.color || 0x8174F2)
        .setTitle("Role Information")
        .setDescription(
          "**Role:** " + role.toString() +
          "\n**Role ID:** " + role.id +
          "\n**Hoisted:** " + (role.hoist ? "Yes" : "No") +
          "\n**Mentionable:** " + (role.mentionable ? "Yes" : "No") +
          "\n**Position from top:** " + position + " of " + ordered.length +
          "\n**Created:** <t:" + Math.floor(role.createdTimestamp / 1000) + ":F>"
        )
        .addFields(
          { name: "Permissions · 1", value: left.slice(0, 1024), inline: true },
          { name: "Permissions · 2", value: right.slice(0, 1024), inline: true }
        )
        .setFooter({ text: "Role ID: " + role.id });
      return respond(context, { embeds: [embed] });
    }
  });

  registerCommand({
    name: "afk",
    description: "Set your AFK status with an optional reason.",
    category: "Utility",
    configureSlash: (builder) => builder.addStringOption((option) =>
      option.setName("reason").setDescription("Why you are away").setMaxLength(200)
    ),
    execute: async (context) => {
      const reason = context.interaction
        ? (context.interaction.options.getString("reason") || "")
        : (context.args || []).join(" ");
      afkUsers.set(context.guild.id + ":" + context.user.id, {
        reason: reason.slice(0, 200),
        since: Date.now()
      });
      return respond(context, "💤 " + context.user.username + " is now AFK" + (reason ? ": " + reason : "") + ".");
    }
  });

  registerCommand({
    name: "slowmode",
    description: "Set or disable slowmode in the current channel.",
    category: "Server Management",
    configureSlash: (builder) => builder.addStringOption((option) =>
      option.setName("duration").setDescription("Examples: 10s, 2m, 1h, or off").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageChannels)) return respond(context, "You need Manage Channels permission.");
      const input = context.interaction
        ? context.interaction.options.getString("duration")
        : (context.args || [])[0];
      const seconds = parseDuration(input);
      if (seconds === null || seconds < 0 || seconds > 21600) return respond(context, "Use a duration from 0 seconds to 6 hours, or off.");
      const channel = channelOf(context);
      if (!channel?.setRateLimitPerUser) return respond(context, "Slowmode is not supported in this channel.");
      const botMember = context.guild.members.me;
      if (!botMember?.permissionsIn(channel).has(PermissionsBitField.Flags.ManageChannels)) return respond(context, "I need Manage Channels permission in this channel.");
      await channel.setRateLimitPerUser(seconds);
      return respond(context, seconds === 0 ? "🐌 Slowmode disabled." : "🐌 Slowmode set to " + seconds + " seconds.");
    }
  });

  for (const action of ["lock", "unlock"]) {
    registerCommand({
      name: action,
      description: action === "lock" ? "Prevent @everyone from sending messages in this channel." : "Allow @everyone to send messages in this channel.",
      category: "Server Management",
      execute: async (context) => {
        if (!hasPermission(context, PermissionsBitField.Flags.ManageChannels)) return respond(context, "You need Manage Channels permission.");
        const channel = channelOf(context);
        if (!channel?.permissionOverwrites?.edit) return respond(context, "This channel does not support permission overwrites.");
        const botMember = context.guild.members.me;
        if (!botMember?.permissionsIn(channel).has(PermissionsBitField.Flags.ManageChannels)) return respond(context, "I need Manage Channels permission in this channel.");
        await channel.permissionOverwrites.edit(context.guild.roles.everyone, {
          SendMessages: action === "lock" ? false : null
        });
        return respond(context, action === "lock"
          ? "🔒 This channel is now locked for @everyone."
          : "🔓 This channel is now unlocked for @everyone.");
      }
    });
  }

  registerCommand({
    name: "purge",
    aliases: ["p", "c"],
    description: "Delete recent messages from the current channel.",
    category: "Utility",
    configureSlash: (builder) => builder.addIntegerOption((option) =>
      option.setName("amount").setDescription("Number of messages to delete").setMinValue(1).setMaxValue(99).setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageMessages)) return respond(context, "You need Manage Messages permission.");
      const amount = context.interaction
        ? context.interaction.options.getInteger("amount")
        : Number((context.args || [])[0]);
      if (!Number.isInteger(amount) || amount < 1 || amount > 99) return respond(context, "Choose a number from 1 to 99.");
      const channel = channelOf(context);
      if (!channel?.bulkDelete || !channel.messages) return respond(context, "Message cleanup is not supported in this channel.");

      const botMember = context.guild.members.me;
      if (!botMember?.permissionsIn(channel).has(PermissionsBitField.Flags.ManageMessages)) return respond(context, "I need Manage Messages permission in this channel.");
      const fetchCount = Math.min(100, amount + (context.message ? 1 : 0));
      const fetched = await channel.messages.fetch({ limit: fetchCount });
      const targets = fetched.filter((item) => !context.message || item.id !== context.message.id).first(amount);
      const deleted = targets.length ? await channel.bulkDelete(targets, true) : new Map();
      if (context.message) {
        await context.message.delete().catch(() => {});
        return channel.send("🧹 Deleted " + deleted.size + " message(s). Messages older than 14 days are skipped by Discord.");
      }
      return respond(context, "🧹 Deleted " + deleted.size + " message(s). Messages older than 14 days are skipped by Discord.");
    }
  });

  registerCommand({
    name: "snipe",
    aliases: ["s"],
    description: "View a recently deleted message from this channel.",
    category: "Utility",
    configureSlash: (builder) => builder.addIntegerOption((option) =>
      option.setName("number").setDescription("Position; 1 is newest").setMinValue(1).setMaxValue(10)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageMessages)) return respond(context, "You need Manage Messages permission.");
      const requested = context.interaction
        ? (context.interaction.options.getInteger("number") || 1)
        : (Number((context.args || [])[0]) || 1);
      const entry = (deletedMessages.get(channelOf(context).id) || [])[requested - 1];
      if (!entry) return respond(context, "There is no cached deleted message at that position.");
      const embed = new EmbedBuilder()
        .setColor(0xD65B5B)
        .setTitle("Deleted Message")
        .setAuthor({ name: entry.authorTag })
        .setDescription(entry.content.slice(0, 4000) || "(No text content)")
        .setTimestamp(entry.time);
      if (entry.attachments.length) {
        embed.addFields({ name: "Attachments", value: entry.attachments.map((url) => "[attachment](" + url + ")").join("\n").slice(0, 1024) });
      }
      return respond(context, { embeds: [embed] });
    }
  });

  registerCommand({
    name: "cs",
    description: "Clear deleted-message history for this channel.",
    category: "Utility",
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageMessages)) return respond(context, "You need Manage Messages permission.");
      deletedMessages.delete(channelOf(context).id);
      return respond(context, "✅ Deleted-message history cleared for this channel.");
    }
  });

  registerCommand({
    name: "es",
    description: "View the most recently edited message in this channel.",
    category: "Utility",
    execute: async (context) => {
      const entry = editedMessages.get(channelOf(context).id);
      if (!entry) return respond(context, "There is no cached edited message in this channel.");
      const embed = new EmbedBuilder()
        .setColor(0xE0C34A)
        .setTitle("Edited Message")
        .setAuthor({ name: entry.authorTag })
        .addFields(
          { name: "Before", value: entry.oldContent.slice(0, 1024) || "(empty)" },
          { name: "After", value: entry.newContent.slice(0, 1024) || "(empty)" }
        )
        .setTimestamp(entry.time);
      return respond(context, { embeds: [embed] });
    }
  });

  registerCommand({
    name: "ces",
    description: "Clear edited-message history for this channel.",
    category: "Utility",
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageMessages)) return respond(context, "You need Manage Messages permission.");
      editedMessages.delete(channelOf(context).id);
      return respond(context, "✅ Edited-message history cleared for this channel.");
    }
  });
}

module.exports = registerUtilityCommands;
