const { ChannelType, PermissionsBitField } = require("discord.js");
const { getPool } = require("../database/postgres");
const { setupTicketSystem, syncTicketPanels } = require("../services/ticket-system");

function canManageTickets(context) {
  return Boolean(
    context.interaction?.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)
    || context.interaction?.memberPermissions?.has(PermissionsBitField.Flags.ManageChannels)
    || context.message?.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild)
    || context.message?.member?.permissions?.has(PermissionsBitField.Flags.ManageChannels)
  );
}
function requireManager(context) {
  if (canManageTickets(context)) return true;
  context.interaction
    ? context.reply({ content: "You need Manage Server or Manage Channels permission.", ephemeral: true })
    : context.reply("You need Manage Server or Manage Channels permission.");
  return false;
}
function panelIdOption(option) {
  return option.setName("panel_id").setDescription("Panel ID from /ticket-panels").setRequired(true);
}

module.exports = function registerTicketCommands(registerCommand) {
  registerCommand({
    name: "ticket-setup",
    description: "Create a ticket panel with Single, Multiple or Selective mode.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addChannelOption((option) => option.setName("panel_channel")
        .setDescription("Text channel where users create tickets")
        .addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addStringOption((option) => option.setName("mode").setDescription("How members choose tickets")
        .addChoices(
          { name: "Single Ticket", value: "single" },
          { name: "Multiple Tickets", value: "multiple" },
          { name: "Selective Tickets", value: "selective" }
        ).setRequired(true))
      .addChannelOption((option) => option.setName("category")
        .setDescription("Optional category for new ticket channels")
        .addChannelTypes(ChannelType.GuildCategory).setRequired(false))
      .addRoleOption((option) => option.setName("support_role")
        .setDescription("Optional role that can view and respond to tickets")
        .setRequired(false))
      .addStringOption((option) => option.setName("title").setDescription("Panel title").setMaxLength(100).setRequired(false))
      .addStringOption((option) => option.setName("description").setDescription("Panel description").setMaxLength(1000).setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-setup to create and publish a ticket panel.");
      return setupTicketSystem(context.interaction);
    }
  });

  registerCommand({
    name: "ticket-panels",
    description: "List this server's ticket panels and their IDs.",
    category: "Tickets",
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-panels to view panel IDs.");
      const result = await getPool().query(
        "SELECT panel_id,name,mode,enabled,panel_channel_id,sync_error FROM ticket_panels WHERE guild_id=$1 ORDER BY created_at DESC LIMIT 25",
        [context.guild.id]
      );
      if (!result.rowCount) return context.reply({ content: "No ticket panels exist yet. Run /ticket-setup first.", ephemeral: true });
      const lines = result.rows.map((panel) =>
        `• **${panel.name}** — ${panel.mode} — ${panel.enabled ? "enabled" : "disabled"}\n  ID: \`${panel.panel_id}\` • Channel: ${panel.panel_channel_id ? "<#" + panel.panel_channel_id + ">" : "not published"}${panel.sync_error ? "\n  Sync error: " + panel.sync_error.slice(0, 180) : ""}`
      );
      return context.reply({ content: lines.join("\n\n"), ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-add",
    description: "Add a ticket type to an existing panel.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("label").setDescription("Name shown to members").setMaxLength(80).setRequired(true))
      .addStringOption((option) => option.setName("description").setDescription("Short explanation shown on the panel").setMaxLength(100).setRequired(true))
      .addChannelOption((option) => option.setName("category").setDescription("Category for tickets of this type").addChannelTypes(ChannelType.GuildCategory).setRequired(false))
      .addRoleOption((option) => option.setName("access_role").setDescription("Role allowed to view and respond to these tickets").setRequired(false))
      .addStringOption((option) => option.setName("permission_mode").setDescription("Whether to ping a separate role")
        .addChoices({ name: "Access only", value: "access" }, { name: "Access + Mention", value: "access_mention" }).setRequired(false))
      .addRoleOption((option) => option.setName("mention_role").setDescription("Role to ping when a ticket opens (Access + Mention only)").setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-add to add a type to a panel.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const label = i.options.getString("label").trim();
      const description = i.options.getString("description").trim();
      const category = i.options.getChannel("category");
      const role = i.options.getRole("access_role");
      const permissionMode = i.options.getString("permission_mode") || "access";
      const mentionRole = i.options.getRole("mention_role");
      if (permissionMode === "access_mention" && (!role || !mentionRole)) {
        return context.reply({ content: "Access + Mention requires both an access role and a separate mention role. Mention-only is not supported.", ephemeral: true });
      }
      if (permissionMode === "access" && mentionRole) {
        return context.reply({ content: "Choose Access + Mention if you want to configure a mention role.", ephemeral: true });
      }
      if (category && category.type !== ChannelType.GuildCategory) return context.reply({ content: "Choose a category channel.", ephemeral: true });
      const panel = await getPool().query("SELECT panel_id,mode FROM ticket_panels WHERE panel_id=$1 AND guild_id=$2", [panelId, i.guildId]);
      if (!panel.rowCount) return context.reply({ content: "That panel ID does not belong to this server. Run /ticket-panels to check it.", ephemeral: true });
      if (panel.rows[0].mode === "single") return context.reply({ content: "Single-ticket panels contain exactly one ticket type. Create a Multiple or Selective panel to add more types.", ephemeral: true });
      const activeTypes = await getPool().query("SELECT COUNT(*)::int AS count FROM ticket_types WHERE panel_id=$1 AND enabled=TRUE", [panelId]);
      if (activeTypes.rows[0].count >= 25) return context.reply({ content: "Discord panels support up to 25 active ticket types. Disable one before adding another.", ephemeral: true });
      const typeKey = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 35) || "ticket-type";
      const duplicate = await getPool().query("SELECT 1 FROM ticket_types WHERE panel_id=$1 AND type_key=$2", [panelId, typeKey]);
      if (duplicate.rowCount) return context.reply({ content: "A ticket type with a similar name already exists in this panel.", ephemeral: true });
      await getPool().query(
        "INSERT INTO ticket_types (guild_id,panel_id,type_key,label,description,category_id,access_role_ids,mention_role_ids,permission_mode,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7::text[],$8::text[],$9,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM ticket_types WHERE panel_id=$2))",
        [i.guildId, panelId, typeKey, label, description, category?.id || null, role ? [role.id] : [], mentionRole ? [mentionRole.id] : [], permissionMode]
      );
      await syncTicketPanels(i.client);
      return context.reply({ content: `Added **${label}** (type key: ${typeKey}) to the panel. It will appear in the published panel after sync.`, ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-question-add",
    description: "Add a form question to a ticket type (up to 12).",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key, based on its label").setMaxLength(35).setRequired(true))
      .addStringOption((option) => option.setName("question").setDescription("Question shown on the form (max 45 characters)").setMaxLength(45).setRequired(true))
      .addStringOption((option) => option.setName("style").setDescription("Answer field style")
        .addChoices({ name: "Short answer", value: "short" }, { name: "Paragraph", value: "paragraph" }).setRequired(true))
      .addBooleanOption((option) => option.setName("required").setDescription("Must members answer this question?").setRequired(false))
      .addStringOption((option) => option.setName("placeholder").setDescription("Optional answer hint").setMaxLength(100).setRequired(false))
      .addIntegerOption((option) => option.setName("max_length").setDescription("Maximum answer length").setMinValue(1).setMaxValue(1000).setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-question-add to add a form question.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const question = i.options.getString("question").trim();
      const style = i.options.getString("style");
      const required = i.options.getBoolean("required") ?? true;
      const placeholder = i.options.getString("placeholder");
      const maxLength = i.options.getInteger("max_length") ?? 500;
      const result = await getPool().query(
        "UPDATE ticket_types SET questions=questions || $4::jsonb,updated_at=NOW() WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 AND jsonb_array_length(questions)<12 RETURNING jsonb_array_length(questions)::int AS question_count",
        [i.guildId, panelId, typeKey, JSON.stringify([{ label: question, style, required, maxLength, ...(placeholder ? { placeholder } : {}) }])]
      );
      if (!result.rowCount) {
        const exists = await getPool().query(
          "SELECT 1 FROM ticket_types WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3",
          [i.guildId, panelId, typeKey]
        );
        if (!exists.rowCount) return context.reply({ content: "Ticket type not found. Check the panel ID and type key.", ephemeral: true });
        return context.reply({ content: "This ticket type already has the maximum of 12 questions.", ephemeral: true });
      }
      await syncTicketPanels(i.client);
      return context.reply({ content: `Added question ${result.rows[0].question_count}/12 to **${typeKey}**.`, ephemeral: true });
    }
  });
  registerCommand({
    name: "ticket-panel-toggle",
    description: "Enable or disable a published ticket panel.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addBooleanOption((option) => option.setName("enabled").setDescription("Should members be able to open tickets from this panel?").setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-panel-toggle to enable or disable a panel.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const enabled = i.options.getBoolean("enabled");
      const result = await getPool().query(
        "UPDATE ticket_panels SET enabled=$3,updated_at=NOW() WHERE panel_id=$1 AND guild_id=$2 RETURNING panel_id",
        [panelId, i.guildId, enabled]
      );
      if (!result.rowCount) return context.reply({ content: "Panel not found in this server. Run /ticket-panels to check its ID.", ephemeral: true });
      await syncTicketPanels(i.client);
      return context.reply({ content: "Ticket panel " + (enabled ? "enabled" : "disabled") + ". The published message will sync shortly.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-panel-logs",
    description: "Set the channel where closed-ticket transcripts are delivered.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addChannelOption((option) => option.setName("channel").setDescription("Transcript log channel").addChannelTypes(ChannelType.GuildText).setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-panel-logs to configure transcript delivery.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const channel = i.options.getChannel("channel");
      const result = await getPool().query(
        "UPDATE ticket_panels SET log_channel_id=$3,updated_at=NOW() WHERE panel_id=$1 AND guild_id=$2 RETURNING panel_id",
        [panelId, i.guildId, channel.id]
      );
      if (!result.rowCount) return context.reply({ content: "Panel not found in this server. Run /ticket-panels to check its ID.", ephemeral: true });
      return context.reply({ content: "Closed-ticket transcripts will be delivered to " + channel.toString() + ".", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-requirements",
    description: "Set the requirements shown before a member opens this ticket type.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addStringOption((option) => option.setName("requirements").setDescription("Requirements or eligibility details").setMaxLength(1000).setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-requirements to configure eligibility details.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const requirements = i.options.getString("requirements").trim();
      const result = await getPool().query(
        "UPDATE ticket_types SET requirements=$4::jsonb,updated_at=NOW() WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 RETURNING label",
        [i.guildId, panelId, typeKey, JSON.stringify({ text: requirements })]
      );
      if (!result.rowCount) return context.reply({ content: "Ticket type not found. Check the panel ID and type key.", ephemeral: true });
      await syncTicketPanels(i.client);
      return context.reply({ content: "Requirements updated for **" + result.rows[0].label + "**.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-toggle",
    description: "Enable or disable a ticket type on a panel.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addBooleanOption((option) => option.setName("enabled").setDescription("Should members be able to select this type?").setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-toggle to enable or disable a type.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const enabled = i.options.getBoolean("enabled");
      const panel = await getPool().query("SELECT mode FROM ticket_panels WHERE panel_id=$1 AND guild_id=$2", [panelId, i.guildId]);
      if (!panel.rowCount) return context.reply({ content: "Panel not found in this server.", ephemeral: true });
      if (enabled) {
        const type = await getPool().query("SELECT ticket_type_id FROM ticket_types WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3", [i.guildId, panelId, typeKey]);
        if (!type.rowCount) return context.reply({ content: "Ticket type not found. Check the panel ID and type key.", ephemeral: true });
        const active = await getPool().query("SELECT COUNT(*)::int AS count FROM ticket_types WHERE panel_id=$1 AND enabled=TRUE AND ticket_type_id<>$2", [panelId, type.rows[0].ticket_type_id]);
        if (panel.rows[0].mode === "single" && active.rows[0].count > 0) {
          return context.reply({ content: "Single-ticket panels can have only one enabled type. Disable the current type first.", ephemeral: true });
        }
        if (panel.rows[0].mode !== "single" && active.rows[0].count >= 25) {
          return context.reply({ content: "Discord panels support up to 25 active ticket types. Disable one first.", ephemeral: true });
        }
      }
      const result = await getPool().query(
        "UPDATE ticket_types SET enabled=$4,updated_at=NOW() WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 RETURNING label",
        [i.guildId, panelId, typeKey, enabled]
      );
      if (!result.rowCount) return context.reply({ content: "Ticket type not found. Check the panel ID and type key.", ephemeral: true });
      await syncTicketPanels(i.client);
      return context.reply({ content: "**" + result.rows[0].label + "** is now " + (enabled ? "enabled." : "disabled."), ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-panel-edit",
    description: "Edit a ticket panel's title, description, mode, colour or channel.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("title").setDescription("New panel title").setMaxLength(100).setRequired(false))
      .addStringOption((option) => option.setName("description").setDescription("New panel description").setMaxLength(1000).setRequired(false))
      .addStringOption((option) => option.setName("mode").setDescription("Panel selection mode")
        .addChoices({ name: "Single Ticket", value: "single" }, { name: "Multiple Tickets", value: "multiple" }, { name: "Selective Tickets", value: "selective" }).setRequired(false))
      .addStringOption((option) => option.setName("color").setDescription("Hex colour without #, e.g. 8174F2").setMaxLength(6).setRequired(false))
      .addChannelOption((option) => option.setName("panel_channel").setDescription("Move the published panel to another text channel").addChannelTypes(ChannelType.GuildText).setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-panel-edit to update a panel.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const title = i.options.getString("title");
      const description = i.options.getString("description");
      const mode = i.options.getString("mode");
      const colorText = i.options.getString("color");
      const nextChannel = i.options.getChannel("panel_channel");
      if (![title, description, mode, colorText, nextChannel].some((value) => value !== null)) {
        return context.reply({ content: "Provide at least one panel setting to change.", ephemeral: true });
      }
      let color;
      if (colorText !== null) {
        if (!/^[0-9a-fA-F]{6}$/.test(colorText)) return context.reply({ content: "Colour must be six hexadecimal characters, without #.", ephemeral: true });
        color = parseInt(colorText, 16);
      }
      const current = await getPool().query("SELECT * FROM ticket_panels WHERE panel_id=$1 AND guild_id=$2", [panelId, i.guildId]);
      if (!current.rowCount) return context.reply({ content: "Panel not found in this server.", ephemeral: true });
      const panel = current.rows[0];
      if (mode === "single" && panel.mode !== "single") {
        const active = await getPool().query("SELECT COUNT(*)::int AS count FROM ticket_types WHERE panel_id=$1 AND enabled=TRUE", [panelId]);
        if (active.rows[0].count > 1) return context.reply({ content: "Disable all but one ticket type before switching this panel to Single Ticket mode.", ephemeral: true });
      }
      if (nextChannel && nextChannel.id !== panel.panel_channel_id && panel.panel_message_id) {
        const oldChannel = await i.guild.channels.fetch(panel.panel_channel_id).catch(() => null);
        const oldMessage = oldChannel?.isTextBased() ? await oldChannel.messages.fetch(panel.panel_message_id).catch(() => null) : null;
        if (oldMessage) await oldMessage.edit({ content: "This ticket panel has moved and is no longer active.", components: [] }).catch(() => {});
      }
      await getPool().query(
        "UPDATE ticket_panels SET title=$3,description=$4,mode=$5,color=$6,panel_channel_id=$7,panel_message_id=$8,updated_at=NOW() WHERE panel_id=$1 AND guild_id=$2",
        [panelId, i.guildId, title ?? panel.title, description ?? panel.description, mode ?? panel.mode, color ?? panel.color,
          nextChannel?.id ?? panel.panel_channel_id, nextChannel && nextChannel.id !== panel.panel_channel_id ? null : panel.panel_message_id]
      );
      await syncTicketPanels(i.client);
      return context.reply({ content: "Ticket panel updated and queued for Discord sync.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-edit",
    description: "Edit a ticket type's label, description, style or emoji.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addStringOption((option) => option.setName("label").setDescription("New button label").setMaxLength(80).setRequired(false))
      .addStringOption((option) => option.setName("description").setDescription("New type description").setMaxLength(100).setRequired(false))
      .addStringOption((option) => option.setName("button_style").setDescription("Button colour style")
        .addChoices({ name: "Blue", value: "primary" }, { name: "Grey", value: "secondary" }, { name: "Green", value: "success" }, { name: "Red", value: "danger" }).setRequired(false))
      .addStringOption((option) => option.setName("emoji").setDescription("Optional button emoji").setMaxLength(32).setRequired(false))
      .addChannelOption((option) => option.setName("category").setDescription("Ticket category for this type").addChannelTypes(ChannelType.GuildCategory).setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-edit to edit a ticket type.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const label = i.options.getString("label");
      const description = i.options.getString("description");
      const style = i.options.getString("button_style");
      const emoji = i.options.getString("emoji");
      const category = i.options.getChannel("category");
      if (category && category.type !== ChannelType.GuildCategory) return context.reply({ content: "Choose a category channel.", ephemeral: true });
      if ([label, description, style, emoji, category].every((value) => value === null)) {
        return context.reply({ content: "Provide at least one setting to change.", ephemeral: true });
      }
      const result = await getPool().query(
        "UPDATE ticket_types SET label=COALESCE($4,label),description=COALESCE($5,description),button_style=COALESCE($6,button_style),emoji=COALESCE($7,emoji),category_id=COALESCE($8,category_id),updated_at=NOW() WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 RETURNING label",
        [i.guildId, panelId, typeKey, label, description, style, emoji, category?.id || null]
      );
      if (!result.rowCount) return context.reply({ content: "Ticket type not found. Check the panel ID and type key.", ephemeral: true });
      await syncTicketPanels(i.client);
      return context.reply({ content: "Ticket type updated: **" + result.rows[0].label + "**.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-question-remove",
    description: "Remove a question from a ticket type by its position.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addIntegerOption((option) => option.setName("position").setDescription("Question number to remove (1–12)").setMinValue(1).setMaxValue(12).setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-question-remove to remove a form question.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const position = i.options.getInteger("position") - 1;
      const type = await getPool().query(
        "SELECT ticket_type_id,questions FROM ticket_types WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3",
        [i.guildId, panelId, typeKey]
      );
      if (!type.rowCount) return context.reply({ content: "Ticket type not found.", ephemeral: true });
      const questions = Array.isArray(type.rows[0].questions) ? type.rows[0].questions : [];
      if (position >= questions.length) return context.reply({ content: "There is no question at that position.", ephemeral: true });
      const removed = questions.splice(position, 1)[0];
      await getPool().query("UPDATE ticket_types SET questions=$2::jsonb,updated_at=NOW() WHERE ticket_type_id=$1", [type.rows[0].ticket_type_id, JSON.stringify(questions)]);
      await syncTicketPanels(i.client);
      return context.reply({ content: "Removed question: **" + String(removed.label || "Question").slice(0, 80) + "**. " + questions.length + "/12 questions remain.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-roles",
    description: "Configure the access and mention roles for a ticket type.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addStringOption((option) => option.setName("permission_mode").setDescription("Role behaviour")
        .addChoices({ name: "Access only", value: "access" }, { name: "Access + Mention", value: "access_mention" }).setRequired(true))
      .addRoleOption((option) => option.setName("access_role").setDescription("Role allowed to view and respond").setRequired(false))
      .addRoleOption((option) => option.setName("mention_role").setDescription("Role to ping when the ticket opens").setRequired(false)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-roles to configure role access.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const mode = i.options.getString("permission_mode");
      const accessRole = i.options.getRole("access_role");
      const mentionRole = i.options.getRole("mention_role");
      if (mode === "access_mention" && (!accessRole || !mentionRole)) {
        return context.reply({ content: "Access + Mention requires both an access role and a separate mention role. Mention-only is not supported.", ephemeral: true });
      }
      if (mode === "access" && mentionRole) return context.reply({ content: "Mention role is only used with Access + Mention.", ephemeral: true });
      const result = await getPool().query(
        "UPDATE ticket_types SET permission_mode=$4,access_role_ids=$5::text[],mention_role_ids=$6::text[],updated_at=NOW() WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 RETURNING label",
        [i.guildId, panelId, typeKey, mode, accessRole ? [accessRole.id] : [], mentionRole ? [mentionRole.id] : []]
      );
      if (!result.rowCount) return context.reply({ content: "Ticket type not found.", ephemeral: true });
      await syncTicketPanels(i.client);
      return context.reply({ content: "Role settings updated for **" + result.rows[0].label + "**.", ephemeral: true });
    }
  });

  registerCommand({
    name: "ticket-type-delete",
    description: "Delete a ticket type that has never been used.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-delete to remove an unused type.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const db = await getPool().connect();
      try {
        await db.query("BEGIN");
        const type = await db.query(
          "SELECT ticket_type_id,label FROM ticket_types WHERE guild_id=$1 AND panel_id=$2 AND type_key=$3 FOR UPDATE",
          [i.guildId, panelId, typeKey]
        );
        if (!type.rowCount) {
          await db.query("ROLLBACK");
          return context.reply({ content: "Ticket type not found.", ephemeral: true });
        }
        const used = await db.query("SELECT 1 FROM tickets WHERE guild_id=$1 AND ticket_type_id=$2 LIMIT 1", [i.guildId, type.rows[0].ticket_type_id]);
        if (used.rowCount) {
          await db.query("ROLLBACK");
          return context.reply({ content: "This type has ticket history and cannot be deleted. Disable it with /ticket-type-toggle instead.", ephemeral: true });
        }
        await db.query("DELETE FROM ticket_types WHERE ticket_type_id=$1", [type.rows[0].ticket_type_id]);
        await db.query("COMMIT");
        await syncTicketPanels(i.client);
        return context.reply({ content: "Deleted unused ticket type **" + type.rows[0].label + "**.", ephemeral: true });
      } catch (error) {
        await db.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        db.release();
      }
    }
  });

  registerCommand({
    name: "ticket-type-order",
    description: "Set the display position of a ticket type.",
    category: "Tickets",
    configureSlash: (builder) => builder
      .addStringOption(panelIdOption)
      .addStringOption((option) => option.setName("type_key").setDescription("Ticket type key").setMaxLength(35).setRequired(true))
      .addIntegerOption((option) => option.setName("position").setDescription("New position (1–25)").setMinValue(1).setMaxValue(25).setRequired(true)),
    execute: async (context) => {
      if (!requireManager(context)) return;
      if (!context.interaction) return context.reply("Use /ticket-type-order to change type order.");
      const i = context.interaction;
      const panelId = i.options.getString("panel_id").trim();
      const typeKey = i.options.getString("type_key").trim().toLowerCase();
      const position = i.options.getInteger("position") - 1;
      const db = await getPool().connect();
      try {
        await db.query("BEGIN");
        const types = await db.query(
          "SELECT ticket_type_id,type_key,sort_order,enabled FROM ticket_types WHERE guild_id=$1 AND panel_id=$2 ORDER BY enabled DESC,sort_order,ticket_type_id FOR UPDATE",
          [i.guildId, panelId]
        );
        const activeTypes = types.rows.filter((row) => row.enabled);
        const disabledTypes = types.rows.filter((row) => !row.enabled);
        const currentIndex = activeTypes.findIndex((row) => row.type_key === typeKey);
        if (currentIndex < 0) {
          await db.query("ROLLBACK");
          return context.reply({ content: "Enabled ticket type not found.", ephemeral: true });
        }
        if (position >= activeTypes.length) {
          await db.query("ROLLBACK");
          return context.reply({ content: "Choose a position between 1 and " + activeTypes.length + ".", ephemeral: true });
        }
        const [moved] = activeTypes.splice(currentIndex, 1);
        activeTypes.splice(position, 0, moved);
        const orderedTypes = [...activeTypes, ...disabledTypes];
        for (let index = 0; index < orderedTypes.length; index++) {
          await db.query("UPDATE ticket_types SET sort_order=$2,updated_at=NOW() WHERE ticket_type_id=$1", [orderedTypes[index].ticket_type_id, index]);
        }
        await db.query("COMMIT");
        await syncTicketPanels(i.client);
        return context.reply({ content: "Moved **" + typeKey + "** to position " + (position + 1) + ".", ephemeral: true });
      } catch (error) {
        await db.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        db.release();
      }
    }
  });

};
