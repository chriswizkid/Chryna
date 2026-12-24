const { PermissionsBitField, ChannelType } = require("discord.js");
const { getDatabase } = require("../database/postgres");

function hasManageServer(context) {
  return context.interaction
    ? Boolean(context.interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild))
    : Boolean(context.message.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild));
}

function getChannel(context) {
  if (context.interaction) return context.interaction.options.getChannel("channel");
  const mentioned = context.message.mentions.channels.first();
  if (mentioned) return mentioned;
  const id = (context.args || []).find((part) => /^\d{15,25}$/.test(part.replace(/[<#>]/g, "")));
  return id ? context.guild.channels.cache.get(id.replace(/[<#>]/g, "")) : null;
}

async function respond(context, message) {
  return context.interaction
    ? context.reply({ content: message, ephemeral: true })
    : context.reply(message);
}

function registerServerSettingsCommands(registerCommand) {
  for (const type of ["welcome", "goodbye"]) {
    const label = type === "welcome" ? "Welcome" : "Goodbye";
    registerCommand({
      name: "set" + type,
      description: "Choose the channel for " + label.toLowerCase() + " messages.",
      category: "Server Settings",
      configureSlash: (builder) => builder.addChannelOption((option) =>
        option.setName("channel").setDescription(label + " message channel")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      ),
      execute: async (context) => {
        if (!hasManageServer(context)) return respond(context, "You need Manage Server permission to change this setting.");
        const channel = getChannel(context);
        if (!channel || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) {
          return respond(context, "Choose a text or announcement channel in this server.");
        }

        const fallback = type === "welcome"
          ? "Welcome {user} to **{server}**! You are member #{numberofmembers}."
          : "Goodbye **{username}**. We'll miss you!";

        await getDatabase().collection("guild_configs").updateOne(
          { guildId: context.guild.id },
          {
            $set: {
              [type]: {
                enabled: true,
                channelId: channel.id,
                message: fallback
              }
            },
            $setOnInsert: {
              guildId: context.guild.id,
              prefix: "-"
            }
          },
          { upsert: true }
        );

        return respond(context, "✅ " + label + " messages are now enabled in " + channel.toString() + ". You can customise the message from the Chryna website.");
      }
    });
  }

  registerCommand({
    name: "prefix",
    description: "Change the command prefix for this server.",
    category: "Server Settings",
    configureSlash: (builder) => builder.addStringOption((option) =>
      option.setName("prefix").setDescription("New prefix (1–5 characters)").setRequired(true).setMinLength(1).setMaxLength(5)
    ),
    execute: async (context) => {
      if (!hasManageServer(context)) return respond(context, "You need Manage Server permission to change the prefix.");
      const prefix = context.interaction
        ? context.interaction.options.getString("prefix")
        : (context.args || [])[0];
      if (!prefix || prefix.length > 5 || /\s/.test(prefix)) {
        return respond(context, "Choose a prefix between 1 and 5 characters with no spaces.");
      }

      await getDatabase().collection("guild_configs").updateOne(
        { guildId: context.guild.id },
        { $set: { prefix }, $setOnInsert: { guildId: context.guild.id } },
        { upsert: true }
      );
      return respond(context, "This server's prefix is now: " + prefix + ".");
    }
  });
}

module.exports = registerServerSettingsCommands;
