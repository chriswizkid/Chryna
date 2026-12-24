const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { isRoleManager } = require("../services/role-automation");

function hasPermission(context, permission) {
  return context.interaction
    ? Boolean(context.interaction.memberPermissions?.has(permission))
    : Boolean(context.message.member?.permissions?.has(permission));
}

async function getTarget(context) {
  if (context.interaction) {
    const user = context.interaction.options.getUser("member");
    return user ? context.guild.members.fetch(user.id).catch(() => null) : null;
  }
  const user = context.message.mentions.users.first();
  return user ? context.guild.members.fetch(user.id).catch(() => null) : null;
}

async function getActor(context) {
  return context.message?.member || context.guild.members.fetch(context.user.id).catch(() => null);
}

function canActorEdit(actor, target, guild) {
  if (!actor || !target || target.id === guild.ownerId) return false;
  return actor.id === guild.ownerId || actor.id === target.id || actor.roles.highest.comparePositionTo(target.roles.highest) > 0;
}

function canBotEdit(target, guild) {
  const bot = guild.members.me;
  return Boolean(bot && target.id !== guild.ownerId &&
    bot.roles.highest.comparePositionTo(target.roles.highest) > 0);
}

function resolveRole(context) {
  if (context.interaction) return context.interaction.options.getRole("role");
  const mentioned = context.message.mentions.roles.first();
  if (mentioned) return mentioned;
  const id = (context.args || []).find((part) => /^\d{15,25}$/.test(part));
  if (id) return context.guild.roles.cache.get(id) || null;
  const name = (context.args || []).filter((part) => !/^<@!?\d+>$/.test(part) && !["add", "give", "remove"].includes(part.toLowerCase())).join(" ").trim().toLowerCase();
  return name ? context.guild.roles.cache.find((role) => role.name.toLowerCase() === name) || null : null;
}

async function respond(context, payload) {
  return context.interaction
    ? context.reply(typeof payload === "string" ? { content: payload, ephemeral: true } : { ...payload, ephemeral: true })
    : context.reply(payload);
}

function registerMemberManagement(registerCommand) {
  registerCommand({
    name: "nick",
    aliases: ["n"],
    description: "Change a member's server nickname.",
    category: "Member Management",
    configureSlash: (builder) => builder
      .addUserOption((o) => o.setName("member").setDescription("Member whose nickname to change").setRequired(true))
      .addStringOption((o) => o.setName("nickname").setDescription("New nickname").setRequired(true).setMaxLength(32)),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageNicknames)) return respond(context, "You need Manage Nicknames permission.");
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const actor = await getActor(context);
      if (!canActorEdit(actor, target, context.guild)) return respond(context, "You cannot change that member's nickname because of Discord's role hierarchy.");
      if (!canBotEdit(target, context.guild)) return respond(context, "I cannot change that member's nickname because of my role hierarchy.");
      const nickname = context.interaction
        ? context.interaction.options.getString("nickname")
        : (context.args || []).filter((part) => !/^<@!?\d+>$/.test(part)).join(" ").trim();
      if (!nickname) return respond(context, "Provide a nickname.");
      await target.setNickname(nickname.slice(0, 32));
      return respond(context, "✏️ Updated " + target.user.tag + "'s nickname.");
    }
  });

  registerCommand({
    name: "clearnick",
    aliases: ["cn"],
    description: "Clear a member's server nickname.",
    category: "Member Management",
    configureSlash: (builder) => builder.addUserOption((o) =>
      o.setName("member").setDescription("Member whose nickname to clear").setRequired(true)
    ),
    execute: async (context) => {
      if (!hasPermission(context, PermissionsBitField.Flags.ManageNicknames)) return respond(context, "You need Manage Nicknames permission.");
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const actor = await getActor(context);
      if (!canActorEdit(actor, target, context.guild)) return respond(context, "You cannot change that member's nickname because of Discord's role hierarchy.");
      if (!canBotEdit(target, context.guild)) return respond(context, "I cannot change that member's nickname because of my role hierarchy.");
      await target.setNickname(null);
      return respond(context, "✅ Cleared " + target.user.tag + "'s nickname.");
    }
  });

  registerCommand({
    name: "role",
    aliases: ["r"],
    description: "Add or remove a role from a member.",
    category: "Member Management",
    configureSlash: (builder) => builder
      .addStringOption((o) => o.setName("action").setDescription("Add or remove the role").setRequired(true)
        .addChoices({ name: "Add", value: "add" }, { name: "Remove", value: "remove" }))
      .addUserOption((o) => o.setName("member").setDescription("Member to update").setRequired(true))
      .addRoleOption((o) => o.setName("role").setDescription("Role to add or remove").setRequired(true)),
    execute: async (context) => {
      const delegatedManager = await isRoleManager(context.guild.id, context.user.id);
      if (!hasPermission(context, PermissionsBitField.Flags.ManageRoles) && !delegatedManager) return respond(context, "You need Manage Roles permission or be selected as a Chryna role manager.");
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const actor = await getActor(context);
      if (!target || target.id === context.guild.ownerId) return respond(context, "You cannot manage roles for the server owner.");
      if (!delegatedManager && !canActorEdit(actor, target, context.guild)) return respond(context, "You cannot manage roles for that member because of Discord role hierarchy.");
      if (!canBotEdit(target, context.guild)) return respond(context, "I cannot manage roles for that member because of my role hierarchy.");

      let action;
      if (context.interaction) action = context.interaction.options.getString("action");
      else action = (context.args || []).find((part) => ["add", "give", "remove"].includes(part.toLowerCase()))?.toLowerCase();
      if (action === "give") action = "add";
      if (!["add", "remove"].includes(action)) return respond(context, "Usage: -role add|remove @member @role.");

      const role = resolveRole(context);
      if (!role) return respond(context, "Select or mention a valid role.");
      const bot = context.guild.members.me;
      if (!bot?.permissions.has(PermissionsBitField.Flags.ManageRoles)) return respond(context, "I need Manage Roles permission.");
      if (role.id === context.guild.id || role.managed || bot.roles.highest.comparePositionTo(role) <= 0) {
        return respond(context, "I cannot manage that role. Move my bot role above it.");
      }
      if (!delegatedManager && actor.id !== context.guild.ownerId && actor.roles.highest.comparePositionTo(role) <= 0) {
        return respond(context, "You cannot manage a role equal to or above your highest role.");
      }

      if (action === "remove") await target.roles.remove(role, "Role removed by " + context.user.tag);
      else await target.roles.add(role, "Role added by " + context.user.tag);
      return respond(context, "✅ " + (action === "remove" ? "Removed " : "Added ") + role.name + (action === "remove" ? " from " : " to ") + target.user.tag + ".");
    }
  });

  registerCommand({
    name: "checkuser",
    aliases: ["cu"],
    description: "View a member's server profile.",
    category: "Member Management",
    configureSlash: (builder) => builder.addUserOption((o) =>
      o.setName("member").setDescription("Member to inspect").setRequired(true)
    ),
    execute: async (context) => {
      const target = await getTarget(context);
      if (!target) return respond(context, "Select or mention a valid server member.");
      const roles = target.roles.cache
        .filter((role) => role.id !== context.guild.id)
        .sort((a, b) => b.position - a.position)
        .map((role) => role.toString());
      const embed = new EmbedBuilder()
        .setColor(target.displayColor || 0x8174F2)
        .setAuthor({ name: target.user.tag, iconURL: target.user.displayAvatarURL({ size: 128 }) })
        .setThumbnail(target.user.displayAvatarURL({ size: 512 }))
        .setTitle("Member Profile")
        .addFields(
          { name: "User ID", value: target.id, inline: true },
          { name: "Account created", value: "<t:" + Math.floor(target.user.createdTimestamp / 1000) + ":F>", inline: true },
          { name: "Joined server", value: target.joinedTimestamp ? "<t:" + Math.floor(target.joinedTimestamp / 1000) + ":R>" : "Unknown", inline: true },
          { name: "Roles", value: roles.join(" ").slice(0, 1024) || "No roles", inline: false }
        );
      return respond(context, { embeds: [embed] });
    }
  });
}

module.exports = registerMemberManagement;
