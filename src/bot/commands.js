const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const prefixCommands = new Map();
const slashCommands = [];
const registeredCommands = [];

function registerCommand({
  name,
  aliases = [],
  description,
  category = "General",
  configureSlash,
  execute,
  slash = true
}) {
  if (!name || typeof execute !== "function" || !description) {
    throw new TypeError("A command requires a name, description, and execute function.");
  }

  const names = [name, ...aliases];
  for (const commandName of names) {
    if (prefixCommands.has(commandName)) {
      throw new Error(`Duplicate command or alias registration: ${commandName}`);
    }
  }

  const definition = { name, aliases, description, category, execute };
  registeredCommands.push(definition);
  for (const commandName of names) prefixCommands.set(commandName, definition);

  if (slash) {
    let builder = new SlashCommandBuilder()
      .setName(name)
      .setDescription(description.slice(0, 100));
    if (configureSlash) builder = configureSlash(builder) || builder;
    slashCommands.push(builder.toJSON());
  }

  return definition;
}

registerCommand({
  name: "ping",
  description: "Check Chryna's response and connection latency.",
  category: "General",
  execute: async ({ reply, client }) => {
    const sent = await reply("Checking connection…");
    const responseMs = Math.max(0, Date.now() - sent.createdTimestamp);
    await sent.edit(`Pong! Gateway: ${client.ws.ping}ms • Response: ${responseMs}ms`);
  }
});

registerCommand({
  name: "help",
  description: "View the available Chryna commands.",
  category: "General",
  execute: async ({ reply }) => {
    const grouped = new Map();
    for (const command of registeredCommands) {
      if (!grouped.has(command.category)) grouped.set(command.category, []);
      grouped.get(command.category).push(command);
    }

    const embed = new EmbedBuilder()
      .setColor(0x8174F2)
      .setTitle("Chryna Commands")
      .setDescription(
        [...grouped.entries()]
          .map(([category, commands]) =>
            `**${category}**\n${commands.map((command) => `\`${command.name}\` — ${command.description}`).join("\n")}`
          )
          .join("\n\n")
      );

    return reply({ embeds: [embed] });
  }
});

require("../commands/fun")(registerCommand);
require("../commands/moderation")(registerCommand);
require("../commands/invites")(registerCommand);
require("../commands/server-settings")(registerCommand);
require("../commands/utility")(registerCommand);
require("../commands/member-management")(registerCommand);
require("../commands/tickets")(registerCommand);

module.exports = { prefixCommands, slashCommands, registeredCommands, registerCommand };
