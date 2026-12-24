const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits
} = require("discord.js");
const { getPool } = require("../database/postgres");

const OPEN_ID = "chryna:ticket:open";
const CLAIM_PREFIX = "chryna:ticket:claim:";
const CLOSE_PREFIX = "chryna:ticket:close:";
const REOPEN_PREFIX = "chryna:ticket:reopen:";

function ticketControls(ticketId, closed = false) {
  const buttons = closed
    ? [new ButtonBuilder().setCustomId(REOPEN_PREFIX + ticketId).setLabel("Reopen").setStyle(ButtonStyle.Success)]
    : [
        new ButtonBuilder().setCustomId(CLAIM_PREFIX + ticketId).setLabel("Claim").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(CLOSE_PREFIX + ticketId).setLabel("Close").setStyle(ButtonStyle.Danger)
      ];
  return new ActionRowBuilder().addComponents(buttons);
}

async function setupTicketSystem(interaction) {
  const panelChannel = interaction.options.getChannel("panel_channel");
  const category = interaction.options.getChannel("category");
  const supportRole = interaction.options.getRole("support_role");
  if (!panelChannel || panelChannel.type !== ChannelType.GuildText) {
    return interaction.reply({ content: "Choose a text channel for the ticket panel.", ephemeral: true });
  }
  if (category && category.type !== ChannelType.GuildCategory) {
    return interaction.reply({ content: "The ticket category must be a category channel.", ephemeral: true });
  }

  const pool = getPool();
  await pool.query(
    `INSERT INTO ticket_configs (guild_id, panel_channel_id, category_id, support_role_id, enabled)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (guild_id) DO UPDATE SET panel_channel_id = EXCLUDED.panel_channel_id,
       category_id = EXCLUDED.category_id, support_role_id = EXCLUDED.support_role_id,
       enabled = TRUE, updated_at = NOW()`,
    [interaction.guildId, panelChannel.id, category?.id || null, supportRole?.id || null]
  );

  const embed = new EmbedBuilder()
    .setColor(0x8174F2)
    .setTitle("Contact Support")
    .setDescription("Need help? Press the button below to create a private support ticket.");
  const message = await panelChannel.send({
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(OPEN_ID).setLabel("Create Ticket").setStyle(ButtonStyle.Primary)
    )]
  });
  await pool.query(
    "UPDATE ticket_configs SET panel_message_id = $2, updated_at = NOW() WHERE guild_id = $1",
    [interaction.guildId, message.id]
  );
  return interaction.reply({ content: "Ticket panel created in " + panelChannel.toString() + ".", ephemeral: true });
}

async function createTicket(interaction) {
  const pool = getPool();
  const configResult = await pool.query(
    "SELECT * FROM ticket_configs WHERE guild_id = $1 AND enabled = TRUE",
    [interaction.guildId]
  );
  const config = configResult.rows[0];
  if (!config) return interaction.reply({ content: "Tickets are not configured in this server yet.", ephemeral: true });

  await interaction.deferReply({ ephemeral: true });
  const counterResult = await pool.query(
    "UPDATE ticket_configs SET ticket_counter = ticket_counter + 1, updated_at = NOW() WHERE guild_id = $1 RETURNING ticket_counter",
    [interaction.guildId]
  );
  const ticketNumber = counterResult.rows[0]?.ticket_counter;
  if (!ticketNumber) return interaction.editReply("Could not allocate a ticket number. Please try again.");

  const permissionOverwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: interaction.user.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles]
    },
    {
      id: interaction.client.user.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages]
    }
  ];
  if (config.support_role_id) {
    permissionOverwrites.push({
      id: config.support_role_id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    });
  }

  let channel;
  try {
    channel = await interaction.guild.channels.create({
      name: "ticket-" + String(ticketNumber).padStart(4, "0"),
      type: ChannelType.GuildText,
      parent: config.category_id || undefined,
      permissionOverwrites,
      reason: "Support ticket opened by " + interaction.user.tag
    });
    const insert = await pool.query(
      `INSERT INTO tickets (guild_id, ticket_number, channel_id, creator_id, category, status)
       VALUES ($1, $2, $3, $4, 'support', 'open') RETURNING id`,
      [interaction.guildId, ticketNumber, channel.id, interaction.user.id]
    );
    const ticketId = insert.rows[0].id;
    const embed = new EmbedBuilder()
      .setColor(0x8174F2)
      .setTitle("Ticket #" + ticketNumber)
      .setDescription("Welcome " + interaction.user.toString() + ". Describe what you need help with and a staff member will respond.")
      .addFields({ name: "Opened by", value: interaction.user.tag, inline: true });
    await channel.send({
      content: config.support_role_id ? "<@&" + config.support_role_id + "> " + interaction.user.toString() : interaction.user.toString(),
      embeds: [embed],
      components: [ticketControls(ticketId)],
      allowedMentions: {
        users: [interaction.user.id],
        roles: config.support_role_id ? [config.support_role_id] : []
      }
    });
    return interaction.editReply("Your ticket has been created: " + channel.toString());
  } catch (error) {
    if (channel) await channel.delete("Ticket setup failed; cleaning up").catch(() => {});
    console.error("[Chryna] Ticket creation failed:", error);
    return interaction.editReply("I couldn't create your ticket. Check my channel and permission settings, then try again.");
  }
}

async function handleTicketButton(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith("chryna:ticket:")) return false;
  if (!interaction.guild || !interaction.guildId) {
    await interaction.reply({ content: "Tickets can only be used inside a server.", ephemeral: true });
    return true;
  }

  if (interaction.customId === OPEN_ID) {
    await createTicket(interaction);
    return true;
  }

  const match = interaction.customId.match(/^(chryna:ticket:(?:claim|close|reopen):)(\\d+)$/);
  if (!match) return false;
  const action = match[1];
  const ticketId = Number(match[2]);
  const result = await getPool().query(
    "SELECT * FROM tickets WHERE id = $1 AND guild_id = $2",
    [ticketId, interaction.guildId]
  );
  const ticket = result.rows[0];
  if (!ticket || !ticket.channel_id) {
    await interaction.reply({ content: "This ticket record could not be found.", ephemeral: true });
    return true;
  }
  const channel = interaction.guild.channels.cache.get(ticket.channel_id)
    || await interaction.guild.channels.fetch(ticket.channel_id).catch(() => null);
  if (!channel) {
    await interaction.reply({ content: "The ticket channel no longer exists.", ephemeral: true });
    return true;
  }

  const configResult = await getPool().query(
    "SELECT support_role_id FROM ticket_configs WHERE guild_id = $1",
    [interaction.guildId]
  );
  const supportRoleId = configResult.rows[0]?.support_role_id;
  const isStaff = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || Boolean(supportRoleId && interaction.member?.roles?.cache?.has(supportRoleId));
  if (action !== CLAIM_PREFIX && !isStaff && ticket.creator_id !== interaction.user.id) {
    await interaction.reply({ content: "Only the ticket opener or server staff can do that.", ephemeral: true });
    return true;
  }
  if (action === CLAIM_PREFIX && !isStaff) {
    await interaction.reply({ content: "Only staff with Manage Channels or Manage Server can claim tickets.", ephemeral: true });
    return true;
  }

  if (action === CLAIM_PREFIX) {
    if (ticket.assigned_staff_id) {
      await interaction.reply({ content: "This ticket has already been claimed.", ephemeral: true });
      return true;
    }
    await getPool().query("UPDATE tickets SET assigned_staff_id = $1 WHERE id = $2 AND guild_id = $3", [interaction.user.id, ticketId, interaction.guildId]);
    await interaction.reply({ content: "Ticket claimed by " + interaction.user.toString() + ".", allowedMentions: { users: [interaction.user.id] } });
    return true;
  }

  if (action === CLOSE_PREFIX) {
    if (ticket.status !== "open") {
      await interaction.reply({ content: "This ticket is already closed.", ephemeral: true });
      return true;
    }
    await getPool().query("UPDATE tickets SET status = 'closed', closed_at = NOW() WHERE id = $1 AND guild_id = $2", [ticketId, interaction.guildId]);
    await channel.permissionOverwrites.edit(ticket.creator_id, { SendMessages: false }).catch(() => {});
    await interaction.update({ content: "Ticket closed by " + interaction.user.tag + ".", components: [ticketControls(ticketId, true)] });
    return true;
  }

  if (action === REOPEN_PREFIX) {
    if (ticket.status !== "closed") {
      await interaction.reply({ content: "This ticket is already open.", ephemeral: true });
      return true;
    }
    await getPool().query("UPDATE tickets SET status = 'open', closed_at = NULL WHERE id = $1 AND guild_id = $2", [ticketId, interaction.guildId]);
    await channel.permissionOverwrites.edit(ticket.creator_id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
    await interaction.update({ content: "Ticket reopened by " + interaction.user.tag + ".", components: [ticketControls(ticketId)] });
    return true;
  }
  return false;
}

function attachTicketSystem(client) {
  client.on("interactionCreate", async (interaction) => {
    try {
      await handleTicketButton(interaction);
    } catch (error) {
      console.error("[Chryna] Ticket interaction failed:", error);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: "The ticket action failed. Please try again.", ephemeral: true }).catch(() => {});
      }
    }
  });
}

module.exports = { setupTicketSystem, attachTicketSystem };
