const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  EmbedBuilder, ModalBuilder, PermissionFlagsBits, StringSelectMenuBuilder,
  TextInputBuilder, TextInputStyle
} = require("discord.js");
const { randomUUID } = require("node:crypto");
const { getPool } = require("../database/postgres");

const P = "chryna:ticket:";
const PAGE_SIZE = 5;
const MAX_QUESTIONS = 12;
const DEFAULT_TYPES = [
  ["general-support", "General Support", "Ask a question or get help from the team.", {}],
  ["custom-role", "Custom Role", "Request a custom role.", { text: "Requires at least 2 server boosts. If you do not meet this requirement, use General Support." }],
  ["host-giveaway", "Host Giveaway", "Request help to host a giveaway.", { text: "Include the giveaway details, prize, duration and proposed rules." }],
  ["giveaway-prize-claim", "Giveaway Prize Claim", "Claim a prize from a community giveaway.", { text: "Include the giveaway you won and any proof requested by the team." }],
  ["content-creator", "Content Creator", "Apply for creator access.", { text: "Requires 400+ subscribers or followers, an active channel/profile and published uploads." }],
  ["pro-player", "Pro Player", "Apply for Pro Player access.", { text: "Standard requirement: Diamond 1 or higher. Staff may review configured exceptions." }]
];

function slug(value) {
  return String(value || "support").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 35) || "support";
}
function controls(id, closed) {
  const list = closed
    ? [new ButtonBuilder().setCustomId(P + "delete:" + id).setLabel("Delete").setStyle(ButtonStyle.Danger)]
    : [new ButtonBuilder().setCustomId(P + "claim:" + id).setLabel("Claim").setStyle(ButtonStyle.Primary),
       new ButtonBuilder().setCustomId(P + "close:" + id).setLabel("Close").setStyle(ButtonStyle.Danger)];
  return new ActionRowBuilder().addComponents(list);
}
function renderPanel(panel, types) {
  const embed = new EmbedBuilder().setColor(Number(panel.color) || 0x8174F2)
    .setTitle(String(panel.title || "Contact Support").slice(0, 256))
    .setDescription(String(panel.description || "Choose a ticket type below.").slice(0, 4000))
    .setFooter({ text: "Chryna Tickets" });
  if (panel.settings && panel.settings.showTypeDescriptions) {
    embed.addFields(types.slice(0, 10).map((t) => ({ name: t.label, value: String(t.description || "Open this ticket type.").slice(0, 1024) })));
  }
  const enabled = types.filter((t) => t.enabled).slice(0, 25);
  let components = [];
  if (panel.mode === "single" && enabled[0]) {
    components = [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(P + "open:" + panel.panel_id + ":" + enabled[0].ticket_type_id)
        .setLabel(String((panel.settings && panel.settings.buttonLabel) || "Create Ticket").slice(0, 80))
        .setStyle(ButtonStyle.Primary)
    )];
  } else if (panel.mode === "selective" && enabled.length) {
    const menu = new StringSelectMenuBuilder().setCustomId(P + "select:" + panel.panel_id)
      .setPlaceholder(String((panel.settings && panel.settings.selectPlaceholder) || "Select a ticket type").slice(0, 150))
      .addOptions(enabled.map((t) => ({
        label: String(t.label).slice(0, 100), value: t.ticket_type_id,
        description: String(t.description || t.label).slice(0, 100),
        ...(t.emoji ? { emoji: t.emoji } : {})
      })));
    components = [new ActionRowBuilder().addComponents(menu)];
  } else if (panel.mode === "multiple") {
    for (let i = 0; i < enabled.length; i += 5) {
      const styles = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
      components.push(new ActionRowBuilder().addComponents(enabled.slice(i, i + 5).map((t) =>
        new ButtonBuilder().setCustomId(P + "type:" + panel.panel_id + ":" + t.ticket_type_id)
          .setLabel(String(t.label).slice(0, 80)).setStyle(styles[t.button_style] || ButtonStyle.Primary)
          .setEmoji(t.emoji || null)
      )));
    }
  }
  return { embeds: [embed], components };
}
async function getPanel(id, guildId) {
  const r = await getPool().query("SELECT * FROM ticket_panels WHERE panel_id=$1 AND guild_id=$2 AND enabled=TRUE", [id, guildId]);
  return r.rows[0] || null;
}
async function getType(panelId, typeId, guildId) {
  const r = await getPool().query("SELECT * FROM ticket_types WHERE panel_id=$1 AND ticket_type_id=$2 AND guild_id=$3 AND enabled=TRUE", [panelId, typeId, guildId]);
  return r.rows[0] || null;
}
async function getTypes(panelId) {
  const r = await getPool().query("SELECT * FROM ticket_types WHERE panel_id=$1 AND enabled=TRUE ORDER BY sort_order,created_at", [panelId]);
  return r.rows;
}
async function ensureTranscriptChannel(client, panel, guild) {
  if (!panel.transcript_enabled || panel.transcript_channel_mode !== "create" || panel.transcript_channel_id) return;
  const roles = await getPool().query(
    "SELECT DISTINCT unnest(access_role_ids) AS role_id FROM ticket_types WHERE panel_id=$1 AND enabled=TRUE",
    [panel.panel_id]
  );
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels] },
    ...roles.rows.filter((row) => guild.roles.cache.has(row.role_id)).map((row) => ({
      id: row.role_id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    }))
  ];
  const created = await guild.channels.create({
    name: "ticket-transcripts",
    type: ChannelType.GuildText,
    permissionOverwrites: overwrites,
    reason: "Private Chryna ticket transcript destination"
  });
  const saved = await getPool().query(
    "UPDATE ticket_panels SET transcript_channel_id=$2,updated_at=NOW() WHERE panel_id=$1 AND transcript_channel_id IS NULL AND transcript_channel_mode='create'",
    [panel.panel_id, created.id]
  );
  if (!saved.rowCount) await created.delete("Another transcript channel was saved first").catch(() => {});
}
async function syncPanel(client, panel) {
  const guild = client.guilds.cache.get(panel.guild_id);
  if (!guild) return;
  await ensureTranscriptChannel(client, panel, guild);
  if (!panel.panel_channel_id) return;
  const channel = await guild.channels.fetch(panel.panel_channel_id).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    await getPool().query("UPDATE ticket_panels SET sync_error=$2 WHERE panel_id=$1", [panel.panel_id, "Panel channel is missing or is not a text channel."]);
    return;
  }
  let message = panel.panel_message_id ? await channel.messages.fetch(panel.panel_message_id).catch(() => null) : null;
  if (!panel.enabled) {
    if (message) await message.edit({
      embeds: [new EmbedBuilder().setColor(0x777777).setTitle(String(panel.title || "Ticket Panel")).setDescription("This ticket panel is currently disabled.")],
      components: []
    });
    await getPool().query("UPDATE ticket_panels SET last_synced_at=NOW(),sync_error=NULL WHERE panel_id=$1", [panel.panel_id]);
    return;
  }
  const payload = renderPanel(panel, await getTypes(panel.panel_id));
  if (message) await message.edit(payload);
  else message = await channel.send(payload);
  await getPool().query("UPDATE ticket_panels SET panel_message_id=$2,last_synced_at=NOW(),sync_error=NULL WHERE panel_id=$1", [panel.panel_id, message.id]);
}
async function syncTicketPanels(client) {
  try {
    const r = await getPool().query("SELECT * FROM ticket_panels WHERE panel_channel_id IS NOT NULL AND (last_synced_at IS NULL OR updated_at>last_synced_at) ORDER BY created_at LIMIT 100");
    for (const panel of r.rows) {
      try { await syncPanel(client, panel); }
      catch (e) {
        console.error("[Chryna] Ticket panel sync failed:", e.message);
        await getPool().query("UPDATE ticket_panels SET sync_error=$2 WHERE panel_id=$1", [panel.panel_id, String(e.message).slice(0, 1000)]).catch(() => {});
      }
    }
  } catch (e) { console.error("[Chryna] Ticket panel sync query failed:", e.message); }
}
async function setupTicketSystem(interaction) {
  const channel = interaction.options.getChannel("panel_channel");
  const category = interaction.options.getChannel("category");
  const role = interaction.options.getRole("support_role");
  const mode = interaction.options.getString("mode") || "selective";
  const title = interaction.options.getString("title") || "Contact Support";
  const description = interaction.options.getString("description") || "Select the option that best matches what you need help with.";
  if (!["single", "multiple", "selective"].includes(mode)) return interaction.reply({ content: "Choose Single, Multiple or Selective mode.", ephemeral: true });
  if (!channel || channel.type !== ChannelType.GuildText) return interaction.reply({ content: "Choose a text channel for the ticket panel.", ephemeral: true });
  if (category && category.type !== ChannelType.GuildCategory) return interaction.reply({ content: "The ticket category must be a category channel.", ephemeral: true });
  await interaction.deferReply({ ephemeral: true });
  const db = await getPool().connect();
  let panel;
  const starterTypes = mode === "single" ? DEFAULT_TYPES.slice(0, 1) : DEFAULT_TYPES;
  try {
    await db.query("BEGIN");
    const p = await db.query(
      "INSERT INTO ticket_panels (guild_id,name,mode,panel_channel_id,title,description,settings) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *",
      [interaction.guildId, "Support " + new Date().toISOString().slice(0, 10), mode, channel.id, title, description, JSON.stringify({ showTypeDescriptions: true })]
    );
    panel = p.rows[0];
    for (let i = 0; i < starterTypes.length; i++) {
      const t = starterTypes[i];
      await db.query(
        "INSERT INTO ticket_types (guild_id,panel_id,type_key,label,description,category_id,requirements,access_role_ids,mention_role_ids,permission_mode,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::text[],ARRAY[]::text[],'access',$9)",
        [interaction.guildId, panel.panel_id, t[0], t[1], t[2], category ? category.id : null, JSON.stringify(t[3]), role ? [role.id] : [], i]
      );
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
  await syncPanel(interaction.client, panel);
  return interaction.editReply(
    (mode === "single" ? "Single-ticket" : mode === "multiple" ? "Multiple-ticket" : "Selective-ticket") +
    " panel created in " + channel.toString() + " with " + starterTypes.length +
    " starter ticket type(s). Panel ID: \`" + panel.panel_id + "\`. Use /ticket-panels to view it, /ticket-type-add to add types, and /ticket-question-add to add form questions."
  );
}
async function allocateNumber(guildId) {
  const r = await getPool().query(
    "INSERT INTO ticket_sequences (guild_id,next_ticket_number) VALUES ($1,COALESCE((SELECT MAX(ticket_number) FROM tickets WHERE guild_id=$1),0)+1) " +
    "ON CONFLICT (guild_id) DO UPDATE SET next_ticket_number=GREATEST(ticket_sequences.next_ticket_number+1,COALESCE((SELECT MAX(ticket_number) FROM tickets WHERE guild_id=$1),0)+1),updated_at=NOW() " +
    "RETURNING next_ticket_number",
    [guildId]
  );
  return r.rows[0].next_ticket_number;
}
async function event(ticketId, guildId, type, actorId, details) {
  await getPool().query("INSERT INTO ticket_events (ticket_id,guild_id,event_type,actor_id,details) VALUES ($1,$2,$3,$4,$5::jsonb)",
    [ticketId, guildId, type, actorId || null, JSON.stringify(details || {})]);
}
async function createTicket(interaction, panel, type, answers, draftId) {
  await interaction.deferReply({ ephemeral: true });
  const number = await allocateNumber(interaction.guildId);
  const access = Array.isArray(type.access_role_ids) ? type.access_role_ids : [];
  const mention = type.permission_mode === "access_mention" && Array.isArray(type.mention_role_ids) ? type.mention_role_ids : [];
  const overwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    ...access.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }))
  ];
  let channel;
  let ticketId;
  try {
    channel = await interaction.guild.channels.create({
      name: "ticket-" + String(number).padStart(4, "0") + "-" + slug(type.type_key || type.label),
      type: ChannelType.GuildText, parent: type.category_id || undefined,
      permissionOverwrites: overwrites, reason: "Ticket opened by " + interaction.user.tag
    });
    const inserted = await getPool().query(
      "INSERT INTO tickets (guild_id,ticket_number,channel_id,creator_id,category,status,panel_id,ticket_type_id,answers,opener_name) VALUES ($1,$2,$3,$4,$5,'open',$6,$7,$8::jsonb,$9) RETURNING id",
      [interaction.guildId, number, channel.id, interaction.user.id, type.type_key || "support", panel.panel_id || null, type.ticket_type_id || null, JSON.stringify(answers || {}), interaction.user.tag]
    );
    ticketId = inserted.rows[0].id;
    const fields = Object.entries(answers || {}).slice(0, 12).map(([k, v]) => ({ name: String(k).slice(0, 256), value: String(v || "—").slice(0, 1024) }));
    const embed = new EmbedBuilder().setColor(Number(panel.color) || 0x8174F2)
      .setTitle("Ticket #" + number + " • " + String(type.label || "Support").slice(0, 180))
      .setDescription("Welcome " + interaction.user.toString() + ". A team member will be with you shortly.")
      .addFields({ name: "Opened by", value: interaction.user.tag, inline: true });
    if (fields.length) embed.addFields(fields);
    const content = [interaction.user.toString(), ...mention.map((id) => "<@&" + id + ">")].join(" ");
    const msg = await channel.send({ content, embeds: [embed], components: [controls(ticketId, false)], allowedMentions: { users: [interaction.user.id], roles: mention, parse: [] } });
    await getPool().query("UPDATE tickets SET control_message_id=$2 WHERE id=$1", [ticketId, msg.id]);
    await event(ticketId, interaction.guildId, "created", interaction.user.id, { panelId: panel.panel_id || null, type: type.type_key || "support" });
    if (draftId) await getPool().query("DELETE FROM ticket_drafts WHERE draft_id=$1", [draftId]);
    return interaction.editReply("Your ticket is ready: " + channel.toString());
  } catch (e) {
    if (channel) await channel.delete("Ticket creation failed").catch(() => {});
    if (ticketId) await getPool().query("DELETE FROM tickets WHERE id=$1", [ticketId]).catch(() => {});
    console.error("[Chryna] Ticket creation failed:", e);
    return interaction.editReply("I couldn't create your ticket. Check my channel permissions and the selected category, then try again.");
  }
}
function questionsOf(type) {
  const list = Array.isArray(type.questions) ? type.questions : [];
  if (list.length > MAX_QUESTIONS) throw new Error("A ticket type can have at most 12 questions.");
  return list;
}
async function showQuestions(interaction, draftId, page, type) {
  const list = questionsOf(type);
  const start = page * PAGE_SIZE;
  const batch = list.slice(start, start + PAGE_SIZE);
  const modal = new ModalBuilder().setCustomId(P + "questions:" + draftId + ":" + page)
    .setTitle((String(type.label || "Ticket") + " • Questions " + (page + 1)).slice(0, 45));
  modal.addComponents(batch.map((q, i) => {
    const input = new TextInputBuilder().setCustomId("a" + (start + i))
      .setLabel(String(q.label || q.question || "Question " + (start + i + 1)).slice(0, 45))
      .setStyle(q.style === "paragraph" ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(q.required !== false).setMaxLength(Math.min(1000, Math.max(1, Number(q.maxLength) || 500)));
    if (q.placeholder) input.setPlaceholder(String(q.placeholder).slice(0, 100));
    return new ActionRowBuilder().addComponents(input);
  }));
  return interaction.showModal(modal);
}
async function startType(interaction, panel, type) {
  const list = questionsOf(type);
  const id = randomUUID();
  await getPool().query("INSERT INTO ticket_drafts (draft_id,guild_id,panel_id,ticket_type_id,user_id) VALUES ($1,$2,$3,$4,$5)",
    [id, interaction.guildId, panel.panel_id, type.ticket_type_id, interaction.user.id]);
  const req = typeof type.requirements === "string" ? type.requirements : (type.requirements && (type.requirements.text || type.requirements.description)) || "";
  if (req) return interaction.reply({
    content: "**" + type.label + " requirements**\n" + String(req).slice(0, 1500) + "\n\nPlease confirm that you have read these requirements.",
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(P + "accept:" + id).setLabel("I understand, continue").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(P + "cancel:" + id).setLabel("Cancel").setStyle(ButtonStyle.Secondary)
    )], ephemeral: true
  });
  if (!list.length) return createTicket(interaction, panel, type, {}, id);
  return showQuestions(interaction, id, 0, type);
}
async function loadDraft(id, interaction) {
  const r = await getPool().query(
    "SELECT d.draft_id,d.guild_id,d.panel_id,d.ticket_type_id,d.user_id,d.answers,p.color,t.label,t.type_key,t.questions,t.requirements,t.category_id,t.access_role_ids,t.mention_role_ids,t.permission_mode FROM ticket_drafts d JOIN ticket_panels p ON p.panel_id=d.panel_id AND p.guild_id=d.guild_id JOIN ticket_types t ON t.ticket_type_id=d.ticket_type_id AND t.panel_id=p.panel_id WHERE d.draft_id=$1 AND d.guild_id=$2 AND d.user_id=$3 AND d.expires_at>NOW()",
    [id, interaction.guildId, interaction.user.id]
  );
  return r.rows[0] || null;
}
async function submitQuestions(interaction, id, page) {
  const draft = await loadDraft(id, interaction);
  if (!draft) { await interaction.reply({ content: "This form expired. Please start again.", ephemeral: true }); return; }
  const list = questionsOf(draft);
  const answers = { ...(draft.answers || {}) };
  const start = page * PAGE_SIZE;
  for (let i = start; i < Math.min(start + PAGE_SIZE, list.length); i++) {
    answers[String(list[i].label || list[i].question || "Question " + (i + 1))] = interaction.fields.getTextInputValue("a" + i);
  }
  await getPool().query("UPDATE ticket_drafts SET answers=$2::jsonb,expires_at=NOW()+INTERVAL '30 minutes' WHERE draft_id=$1", [id, JSON.stringify(answers)]);
  if ((page + 1) * PAGE_SIZE < list.length) { await showQuestions(interaction, id, page + 1, draft); return; }
  const panel = await getPanel(draft.panel_id, interaction.guildId);
  const type = await getType(draft.panel_id, draft.ticket_type_id, interaction.guildId);
  if (!panel || !type) { await interaction.reply({ content: "This ticket type is no longer available.", ephemeral: true }); return; }
  await createTicket(interaction, panel, type, answers, id);
}
async function ticketsEnabled(guildId) {
  const r = await getPool().query("SELECT modules FROM guild_configs WHERE guild_id=$1", [guildId]);
  return r.rows[0]?.modules?.tickets !== false;
}
async function getTicket(id, guildId) {
  const r = await getPool().query("SELECT * FROM tickets WHERE id=$1 AND guild_id=$2", [id, guildId]);
  return r.rows[0] || null;
}
async function isStaff(interaction, ticket) {
  if (interaction.memberPermissions && (interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels) || interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild))) return true;
  let roleIds = [];
  if (ticket.ticket_type_id) {
    const r = await getPool().query("SELECT access_role_ids FROM ticket_types WHERE ticket_type_id=$1 AND guild_id=$2", [ticket.ticket_type_id, interaction.guildId]);
    roleIds = r.rows[0]?.access_role_ids || [];
  } else {
    const r = await getPool().query("SELECT support_role_id FROM ticket_configs WHERE guild_id=$1", [interaction.guildId]);
    if (r.rows[0]?.support_role_id) roleIds = [r.rows[0].support_role_id];
  }
  if (!roleIds.length) return false;
  const member = interaction.guild.members.cache.get(interaction.user.id)
    || await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  return Boolean(member && roleIds.some((id) => member.roles.cache.has(id)));
}
async function transcript(channel) {
  const collected = [];
  let before;
  while (collected.length < 5000) {
    const batch = await channel.messages.fetch({
      limit: Math.min(100, 5000 - collected.length),
      ...(before ? { before } : {})
    });
    if (!batch.size) break;
    const page = [...batch.values()];
    collected.push(...page);
    const oldest = page.reduce((current, message) =>
      !current || message.createdTimestamp < current.createdTimestamp ? message : current, null);
    if (!oldest || oldest.id === before) break;
    before = oldest.id;
    if (batch.size < 100) break;
  }
  const ordered = collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = ordered.map((m) => "[" + new Date(m.createdTimestamp).toISOString() + "] " +
    (m.author ? m.author.tag + " (" + m.author.id + ")" : "Unknown") + ": " + (m.content || "") +
    ([...m.attachments.values()].length ? " [Attachments: " + [...m.attachments.values()].map((a) => a.url).join(" ") + "]" : ""));
  const output = lines.join("\n");
  return {
    content: (collected.length >= 5000 ? "[Transcript limited to the latest 5,000 messages.]\n" : "") + output.slice(0, 500000),
    count: ordered.length
  };
}
async function closeTicket(interaction, ticket, channel, reason) {
  const panelResult = ticket.panel_id
    ? await getPool().query("SELECT transcript_enabled,transcript_channel_mode,transcript_channel_id,log_channel_id FROM ticket_panels WHERE panel_id=$1 AND guild_id=$2", [ticket.panel_id, interaction.guildId])
    : { rows: [] };
  const panel = panelResult.rows[0] || null;
  const transcriptEnabled = Boolean(panel && panel.transcript_enabled);
  let transcriptData = null;
  let transcriptFileName = null;
  if (transcriptEnabled) {
    transcriptData = await transcript(channel);
    transcriptFileName = "ticket-" + ticket.ticket_number + "-transcript.txt";
    await getPool().query(
      "INSERT INTO ticket_transcripts (ticket_id,guild_id,channel_id,content,message_count,file_name,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (ticket_id) DO UPDATE SET content=EXCLUDED.content,message_count=EXCLUDED.message_count,file_name=EXCLUDED.file_name,created_by=EXCLUDED.created_by,created_at=NOW()",
      [ticket.id, interaction.guildId, channel.id, transcriptData.content, transcriptData.count, transcriptFileName, interaction.user.id]
    );
  }
  await getPool().query("UPDATE tickets SET status='closed',closed_at=NOW(),closed_by=$2,close_reason=$3 WHERE id=$1",
    [ticket.id, interaction.user.id, reason.slice(0, 1000)]);
  await event(ticket.id, interaction.guildId, "closed", interaction.user.id, { reason, transcriptGenerated: transcriptEnabled });
  await channel.permissionOverwrites.edit(ticket.creator_id, { SendMessages: false }).catch(() => {});
  const msg = ticket.control_message_id ? await channel.messages.fetch(ticket.control_message_id).catch(() => null) : null;
  if (msg) await msg.edit({ content: "Ticket closed by " + interaction.user.toString() + ". Reason: " + reason, components: [controls(ticket.id, true)], allowedMentions: { users: [interaction.user.id], parse: [] } }).catch(() => {});
  else await channel.send({ content: "Ticket closed by " + interaction.user.toString() + ". Reason: " + reason, components: [controls(ticket.id, true)] });
  if (!transcriptEnabled || !transcriptData) return;
  const makeFile = () => new AttachmentBuilder(Buffer.from(transcriptData.content || "No messages captured.", "utf8"), { name: transcriptFileName });
  let dmChannelId = null;
  let dmMessageId = null;
  try {
    const dm = await interaction.user.send({
      content: "Transcript for ticket #" + ticket.ticket_number + " (" + interaction.guild.name + "). This copy expires after 7 days.",
      files: [makeFile()],
      allowedMentions: { parse: [] }
    });
    dmChannelId = dm.channelId;
    dmMessageId = dm.id;
    await event(ticket.id, interaction.guildId, "transcript_dm_sent", interaction.user.id);
  } catch (error) {
    await event(ticket.id, interaction.guildId, "transcript_dm_failed", interaction.user.id, { error: String(error.message).slice(0, 300) });
  }
  const destinationId = panel.transcript_channel_mode === "none" ? null : panel.transcript_channel_id;
  const log = destinationId ? await interaction.guild.channels.fetch(destinationId).catch(() => null) : null;
  let deliveryMessageId = null;
  if (log?.isTextBased() && log.isSendable()) {
    try {
      const posted = await log.send({
        content: "Transcript for ticket #" + ticket.ticket_number + ". Closed by " + interaction.user.tag + ". This copy expires after 7 days. Reason: " + reason,
        files: [makeFile()],
        allowedMentions: { parse: [] }
      });
      deliveryMessageId = posted.id;
    } catch (error) {
      await event(ticket.id, interaction.guildId, "transcript_channel_failed", interaction.user.id, { error: String(error.message).slice(0, 300) });
    }
  }
  await getPool().query(
    "UPDATE ticket_transcripts SET dm_channel_id=$2,dm_message_id=$3,delivery_channel_id=$4,delivery_message_id=$5 WHERE ticket_id=$1",
    [ticket.id, dmChannelId, dmMessageId, destinationId, deliveryMessageId]
  );
}
async function handleButton(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith(P)) return false;
  const a = interaction.customId.slice(P.length).split(":");
  const action = a[0];
  if (["open", "type", "accept"].includes(action) && !(await ticketsEnabled(interaction.guildId))) {
    await interaction.reply({ content: "Ticket creation is disabled for this server.", ephemeral: true });
    return true;
  }
  if (action === "open" || action === "type") {
    if (action === "open" && !a[1]) {
      await interaction.reply({ content: "This ticket panel is no longer configured. Please use a current panel from the Chryna website.", ephemeral: true });
      return true;
    }
    const panel = await getPanel(a[1], interaction.guildId);
    const typeId = a[2] || (await getTypes(a[1]))[0]?.ticket_type_id;
    const type = panel && typeId ? await getType(a[1], typeId, interaction.guildId) : null;
    if (!panel || !type) { await interaction.reply({ content: "This ticket type is unavailable.", ephemeral: true }); return true; }
    await startType(interaction, panel, type); return true;
  }
  if (action === "accept" || action === "cancel") {
    const d = await loadDraft(a[1], interaction);
    if (!d) { await interaction.reply({ content: "This form expired. Please start again.", ephemeral: true }); return true; }
    if (action === "cancel") { await getPool().query("DELETE FROM ticket_drafts WHERE draft_id=$1", [a[1]]); await interaction.update({ content: "Ticket request cancelled.", components: [] }); return true; }
    const panel = await getPanel(d.panel_id, interaction.guildId);
    const type = await getType(d.panel_id, d.ticket_type_id, interaction.guildId);
    if (!panel || !type) { await interaction.update({ content: "This ticket type is no longer available.", components: [] }); return true; }
    if (!questionsOf(type).length) await createTicket(interaction, panel, type, {}, a[1]);
    else await showQuestions(interaction, a[1], 0, type);
    return true;
  }
  if (action === "close") {
    const ticket = await getTicket(Number(a[1]), interaction.guildId);
    if (!ticket || ticket.status !== "open") { await interaction.reply({ content: "This ticket is not open.", ephemeral: true }); return true; }
    if (!(await isStaff(interaction, ticket)) && ticket.creator_id !== interaction.user.id) { await interaction.reply({ content: "Only the opener or authorised staff can close this ticket.", ephemeral: true }); return true; }
    const modal = new ModalBuilder().setCustomId(P + "close-reason:" + ticket.id).setTitle("Close Ticket");
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId("reason").setLabel("Reason for closing").setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(3).setMaxLength(1000)
    ));
    await interaction.showModal(modal); return true;
  }
  const ticket = await getTicket(Number(a[1]), interaction.guildId);
  if (!ticket) { await interaction.reply({ content: "Ticket record not found.", ephemeral: true }); return true; }
  const channel = await interaction.guild.channels.fetch(ticket.channel_id).catch(() => null);
  if (!channel) { await interaction.reply({ content: "Ticket channel no longer exists.", ephemeral: true }); return true; }
  const staff = await isStaff(interaction, ticket);
  if (action === "claim") {
    if (!staff) { await interaction.reply({ content: "Only authorised ticket staff can claim this ticket.", ephemeral: true }); return true; }
    const r = await getPool().query("UPDATE tickets SET assigned_staff_id=$1 WHERE id=$2 AND guild_id=$3 AND status='open' AND assigned_staff_id IS NULL RETURNING id", [interaction.user.id, ticket.id, interaction.guildId]);
    if (!r.rowCount) { await interaction.reply({ content: "This ticket is already claimed or closed.", ephemeral: true }); return true; }
    await event(ticket.id, interaction.guildId, "claimed", interaction.user.id);
    await channel.send({ content: "This ticket has been claimed by " + interaction.user.toString() + ".", allowedMentions: { users: [interaction.user.id], parse: [] } });
    await interaction.reply({ content: "Ticket claimed successfully.", ephemeral: true }); return true;
  }
  if (action === "delete") {
    if (!staff || ticket.status !== "closed") { await interaction.reply({ content: "Only authorised staff can delete a closed ticket.", ephemeral: true }); return true; }
    await getPool().query("UPDATE tickets SET status='deleted' WHERE id=$1", [ticket.id]);
    await event(ticket.id, interaction.guildId, "deleted", interaction.user.id);
    await interaction.reply({ content: "Ticket channel deleted.", ephemeral: true });
    await channel.delete("Ticket deleted by " + interaction.user.tag); return true;
  }
  return false;
}
async function handleSelect(interaction) {
  if (!interaction.isStringSelectMenu() || !interaction.customId.startsWith(P + "select:")) return false;
  if (!(await ticketsEnabled(interaction.guildId))) {
    await interaction.reply({ content: "Ticket creation is disabled for this server.", ephemeral: true });
    return true;
  }
  const panelId = interaction.customId.slice((P + "select:").length);
  const panel = await getPanel(panelId, interaction.guildId);
  const type = panel ? await getType(panelId, interaction.values[0], interaction.guildId) : null;
  if (!panel || !type) await interaction.reply({ content: "That ticket type is unavailable.", ephemeral: true });
  else await startType(interaction, panel, type);
  return true;
}
async function handleModal(interaction) {
  if (!interaction.isModalSubmit() || !interaction.customId.startsWith(P)) return false;
  const a = interaction.customId.slice(P.length).split(":");
  if (a[0] === "questions") {
    if (!(await ticketsEnabled(interaction.guildId))) {
      await interaction.reply({ content: "Ticket creation is disabled for this server.", ephemeral: true });
      return true;
    }
    await submitQuestions(interaction, a[1], Number(a[2]));
    return true;
  }
  if (a[0] === "close-reason") {
    const ticket = await getTicket(Number(a[1]), interaction.guildId);
    if (!ticket || ticket.status !== "open") { await interaction.reply({ content: "This ticket is no longer open.", ephemeral: true }); return true; }
    if (!(await isStaff(interaction, ticket)) && ticket.creator_id !== interaction.user.id) { await interaction.reply({ content: "You are not authorised to close this ticket.", ephemeral: true }); return true; }
    const channel = await interaction.guild.channels.fetch(ticket.channel_id).catch(() => null);
    if (!channel) { await interaction.reply({ content: "Ticket channel no longer exists.", ephemeral: true }); return true; }
    const reason = interaction.fields.getTextInputValue("reason").trim();
    if (reason.length < 3) { await interaction.reply({ content: "Please enter a meaningful closing reason.", ephemeral: true }); return true; }
    await interaction.deferReply({ ephemeral: true });
    await closeTicket(interaction, ticket, channel, reason);
    await interaction.editReply("Ticket closed and transcript saved."); return true;
  }
  return false;
}
function isDiscordNotFound(error) {
  return error?.status === 404 || error?.code === 10003 || error?.code === 10008;
}
async function purgeExpiredTicketTranscripts(client) {
  try {
    const expired = await getPool().query(
      "SELECT ticket_id,guild_id,dm_channel_id,dm_message_id,delivery_channel_id,delivery_message_id FROM ticket_transcripts WHERE expires_at<=NOW() AND expired_at IS NULL ORDER BY expires_at LIMIT 100"
    );
    for (const row of expired.rows) {
      let deliveryCleanupComplete = true;
      for (const [channelId, messageId] of [
        [row.dm_channel_id, row.dm_message_id],
        [row.delivery_channel_id, row.delivery_message_id]
      ]) {
        if (!channelId || !messageId) continue;
        let channel;
        try {
          channel = await client.channels.fetch(channelId);
        } catch (error) {
          if (isDiscordNotFound(error)) continue;
          deliveryCleanupComplete = false;
          continue;
        }
        if (!channel) { deliveryCleanupComplete = false; continue; }
        if (!channel.isTextBased()) { deliveryCleanupComplete = false; continue; }
        let message;
        try {
          message = await channel.messages.fetch(messageId);
        } catch (error) {
          if (isDiscordNotFound(error)) continue;
          deliveryCleanupComplete = false;
          continue;
        }
        if (!message) { deliveryCleanupComplete = false; continue; }
        if (message.author?.id !== client.user.id) { deliveryCleanupComplete = false; continue; }
        try { await message.delete(); }
        catch (error) {
          if (!isDiscordNotFound(error)) deliveryCleanupComplete = false;
        }
      }
      await getPool().query(
        "UPDATE ticket_transcripts SET content=CASE WHEN $2 THEN NULL ELSE content END,expired_at=CASE WHEN $2 THEN NOW() ELSE NULL END,dm_channel_id=CASE WHEN $2 THEN NULL ELSE dm_channel_id END,dm_message_id=CASE WHEN $2 THEN NULL ELSE dm_message_id END,delivery_channel_id=CASE WHEN $2 THEN NULL ELSE delivery_channel_id END,delivery_message_id=CASE WHEN $2 THEN NULL ELSE delivery_message_id END WHERE ticket_id=$1 AND expired_at IS NULL",
        [row.ticket_id, deliveryCleanupComplete]
      );
    }
  } catch (error) {
    console.error("[Chryna] Transcript retention cleanup failed:", error.message);
  }
}
function attachTicketSystem(client) {
  client.on("interactionCreate", async (interaction) => {
    try {
      const handled = await handleButton(interaction) || await handleSelect(interaction) || await handleModal(interaction);
      if (!handled) return;
    } catch (e) {
      console.error("[Chryna] Ticket interaction failed:", e);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: "The ticket action failed. Please try again.", ephemeral: true }).catch(() => {});
      }
    }
  });
  const sync = () => void syncTicketPanels(client);
  const cleanup = () => void purgeExpiredTicketTranscripts(client);
  client.once("ready", () => { sync(); cleanup(); });
  const timer = setInterval(sync, 15000);
  const retentionTimer = setInterval(cleanup, 6 * 60 * 60 * 1000);
  if (timer.unref) timer.unref();
  if (retentionTimer.unref) retentionTimer.unref();
}
module.exports = { setupTicketSystem, attachTicketSystem, syncTicketPanels, DEFAULT_TYPES };
