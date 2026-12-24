const {
  Client,
  GatewayIntentBits,
  Partials,
  Events
} = require("discord.js");
const { getDatabase } = require("../database/postgres");
const { prefixCommands, slashCommands } = require("./commands");
const { attachInviteTracker } = require("../services/invite-tracker");
const { attachMessageCache, handleAfkMessage } = require("../services/message-cache");
const { attachAuditLogger } = require("../services/audit-logger");
const { attachAutoMod } = require("../services/automod");
const { attachRoleAutomation } = require("../services/role-automation");
const { runCustomCommand } = require("../services/custom-commands");
const { attachTicketSystem } = require("../services/ticket-system");

const DEFAULT_PREFIX = "-";

const MODULE_KEYS = Object.freeze({
  "General": "general",
  "Fun & Social": "fun_social",
  "Moderation": "moderation",
  "Member Management": "member_management",
  "Utility": "utility",
  "Server Information": "server_information",
  "Server Management": "server_management",
  "Server Settings": "server_settings",
  "Tickets": "tickets"
});

function isModuleEnabled(config, command) {
  const moduleKey = MODULE_KEYS[command.category] || "general";
  return config?.modules?.[moduleKey] !== false;
}

async function ensureGuildConfig(guildId) {
  await getDatabase().collection("guild_configs").updateOne(
    { guildId },
    {
      $setOnInsert: {
        guildId,
        prefix: DEFAULT_PREFIX,
        createdAt: new Date(),
        modules: {},
        welcome: { enabled: false },
        goodbye: { enabled: false },
        inviteTracking: { enabled: false },
        auditLogs: { enabled: false }
      }
    },
    { upsert: true }
  );
}

function createBotClient() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildInvites,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Channel, Partials.Message, Partials.User, Partials.GuildMember]
  });

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Chryna] Logged in as ${readyClient.user.tag}`);

    try {
      await Promise.all(readyClient.guilds.cache.map((guild) => ensureGuildConfig(guild.id)));
      console.log(`[Chryna] Initialised configuration for ${readyClient.guilds.cache.size} servers.`);
    } catch (error) {
      console.error("[Chryna] Existing server configuration initialisation failed:", error);
    }

    try {
      await readyClient.application.commands.set(slashCommands);
      console.log(`[Chryna] Registered ${slashCommands.length} global slash commands.`);
    } catch (error) {
      console.error("[Chryna] Slash command registration failed:", error);
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    try {
      await ensureGuildConfig(guild.id);
      console.log(`[Chryna] Joined ${guild.name} (${guild.id})`);
    } catch (error) {
      console.error(`[Chryna] Could not initialise guild ${guild.id}:`, error);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (!message.guild || message.author.bot || !message.content) return;

    try {
      const config = await getDatabase().collection("guild_configs").findOne({
        guildId: message.guild.id
      });
      const prefix = config?.prefix || DEFAULT_PREFIX;
      const mentionPrefix = new RegExp("^<@!?" + client.user.id + ">\\\\s*");
      const mentionMatch = message.content.match(mentionPrefix);
      const startsWithMention = Boolean(mentionMatch);
      const startsWithPrefix = message.content.startsWith(prefix);
      const firstWord = startsWithPrefix ? message.content.slice(prefix.length).trim().split(/\\s+/)[0]?.toLowerCase() : "";
      if (firstWord !== "afk") await handleAfkMessage(message);
      if (!startsWithPrefix && !startsWithMention) return;

      const input = (startsWithMention ? message.content.slice(mentionMatch[0].length) : message.content.slice(prefix.length)).trim();
      if (!input) return;

      const [name, ...args] = input.split(/\s+/);
      const command = prefixCommands.get(name.toLowerCase());
      if (!command) {
        await runCustomCommand(message, input, prefix);
        return;
      }
      if (!isModuleEnabled(config, command)) {
        await message.reply("That feature is currently disabled for this server.");
        return;
      }

      await getDatabase().collection("command_usage").insertOne({
        guildId: message.guild.id,
        commandName: command.name,
        userId: message.author.id,
        channelId: message.channel.id,
        usedAt: new Date()
      }).catch((error) => console.error("[Chryna] Command usage write failed:", error));

      await command.execute({
        client,
        message,
        guild: message.guild,
        member: message.member,
        user: message.author,
        args,
        reply: (payload) => message.reply(payload)
      });
    } catch (error) {
      console.error("[Chryna] Prefix command failed:", error);
      if (message.channel.isSendable()) {
        await message.reply("Something went wrong while running that command.").catch(() => {});
      }
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand() || !interaction.guildId) return;

    const command = prefixCommands.get(interaction.commandName);
    if (!command) return;

    try {
      const config = await getDatabase().collection("guild_configs").findOne({
        guildId: interaction.guildId
      });
      if (!isModuleEnabled(config, command)) {
        await interaction.reply({ content: "That feature is currently disabled for this server.", ephemeral: true });
        return;
      }

      await getDatabase().collection("command_usage").insertOne({
        guildId: interaction.guildId,
        commandName: command.name,
        userId: interaction.user.id,
        channelId: interaction.channelId,
        usedAt: new Date()
      }).catch((error) => console.error("[Chryna] Command usage write failed:", error));

      await command.execute({
        client,
        interaction,
        guild: interaction.guild,
        member: interaction.member,
        user: interaction.user,
        args: [],
        reply: (payload) => interaction.reply(typeof payload === "string" ? { content: payload, fetchReply: true } : { ...payload, fetchReply: true }),
        config
      });
    } catch (error) {
      console.error("[Chryna] Slash command failed:", error);
      const response = { content: "Something went wrong while running that command.", ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(response).catch(() => {});
      } else {
        await interaction.reply(response).catch(() => {});
      }
    }
  });

  attachInviteTracker(client);
  attachMessageCache(client);
  attachAuditLogger(client);
  attachAutoMod(client);
  attachRoleAutomation(client);
  attachTicketSystem(client);

  client.on(Events.Error, (error) => console.error("[Chryna] Discord client error:", error));
  client.on(Events.Warn, (warning) => console.warn("[Chryna] Discord warning:", warning));

  return client;
}

module.exports = { createBotClient, DEFAULT_PREFIX, MODULE_KEYS };
