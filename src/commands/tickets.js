const { ChannelType, PermissionsBitField } = require("discord.js");
const { setupTicketSystem } = require("../services/ticket-system");

module.exports = function registerTicketCommands(registerCommand) {
  registerCommand({
    name: "ticket-setup",
    description: "Create a support ticket panel for this server.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addChannelOption((option) => option.setName("panel_channel")
        .setDescription("Text channel where users create tickets")
        .addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addChannelOption((option) => option.setName("category")
        .setDescription("Optional category for new ticket channels")
        .addChannelTypes(ChannelType.GuildCategory).setRequired(false))
      .addRoleOption((option) => option.setName("support_role")
        .setDescription("Optional role that can view and respond to tickets")
        .setRequired(false)),
    execute: async (context) => {
      const allowed = context.interaction?.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)
        || context.interaction?.memberPermissions?.has(PermissionsBitField.Flags.ManageChannels)
        || context.message?.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild)
        || context.message?.member?.permissions?.has(PermissionsBitField.Flags.ManageChannels);
      if (!allowed) {
        return context.interaction
          ? context.reply({ content: "You need Manage Server or Manage Channels permission.", ephemeral: true })
          : context.reply("You need Manage Server or Manage Channels permission.");
      }
      if (!context.interaction) {
        return context.reply("Use the /ticket-setup slash command to configure the panel.");
      }
      return setupTicketSystem(context.interaction);
    }
  });
};
