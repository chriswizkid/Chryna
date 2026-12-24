const { EmbedBuilder } = require("discord.js");
const { getDatabase } = require("../database/postgres");

function registerInviteCommands(registerCommand) {
  registerCommand({
    name: "invites",
    aliases: ["invite"],
    description: "View invite statistics for a server member.",
    category: "Utility",
    configureSlash: (builder) => builder.addUserOption((option) =>
      option.setName("member").setDescription("Member whose invites to view").setRequired(false)
    ),
    execute: async (context) => {
      const selectedUser = context.interaction
        ? context.interaction.options.getUser("member")
        : context.message.mentions.users.first();
      const user = selectedUser || context.user;

      const records = await getDatabase().collection("invite_events")
        .find({ guildId: context.guild.id, inviterId: user.id })
        .sort({ joinedAt: -1 })
        .limit(500)
        .toArray();

      const humanRecords = records.filter((record) => !record.isBot);
      const active = humanRecords.filter((record) => !record.leftAt).length;
      const left = humanRecords.filter((record) => Boolean(record.leftAt)).length;
      const embed = new EmbedBuilder()
        .setColor(0x8174F2)
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ size: 128 }) })
        .setTitle("Invite Statistics")
        .addFields(
          { name: "Total tracked", value: String(humanRecords.length), inline: true },
          { name: "Currently here", value: String(active), inline: true },
          { name: "Left", value: String(left), inline: true }
        )
        .setFooter({ text: "Only invites Chryna could identify are counted." })
        .setTimestamp();

      const reply = { embeds: [embed], allowedMentions: { parse: [] } };
      return context.reply(reply);
    }
  });
}

module.exports = registerInviteCommands;
