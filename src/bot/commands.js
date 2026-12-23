const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const prefixCommands = new Map();
const slashCommands = [];

function registerCommand({ name, description, category = "General", execute, slash = true }) {
  if (!name || typeof execute !== "function") {
    throw new TypeError("A command requires a name and execute function.");
  }
  if (prefixCommands.has(name)) {
    throw new Error(`Duplicate command registration: ${name}`);
  }

  const definition = { name, description, category, execute };
  prefixCommands.set(name, definition);

  if (slash) {
    slashCommands.push(
      new SlashCommandBuilder()
        .setName(name)
        .setDescription(description.slice(0, 100))
        .toJSON()
    );
  }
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
    for (const command of prefixCommands.values()) {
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

module.exports = { prefixCommands, slashCommands, registerCommand };
