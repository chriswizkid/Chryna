const { Events, EmbedBuilder, PermissionsBitField } = require("discord.js");
const { getPool } = require("../database/postgres");

const userBuckets = new Map();
const duplicateBuckets = new Map();
const lastAction = new Map();
const settingsCache = new Map();

async function getAutoModSettings(guildId) {
  const now = Date.now();
  const cached = settingsCache.get(guildId);
  if (cached && now - cached.loadedAt < 10000) return cached.settings;
  const result = await getPool().query("SELECT automod FROM guild_configs WHERE guild_id=$1 LIMIT 1", [guildId]);
  const settings = result.rows[0]?.automod ?? null;
  settingsCache.set(guildId, { settings, loadedAt: now });
  return settings;
}

function countEmoji(value) {
  return [...String(value).matchAll(/\p{Extended_Pictographic}/gu)].length;
}

function hasBlockedLink(content, settings) {
  const urls = String(content).match(/https?:\/\/[^\s<>]+/gi) || [];
  const blocked = (settings.blockedDomains || []).map((item) => String(item).toLowerCase());
  for (const raw of urls) {
    let host = "";
    try { host = new URL(raw).hostname.toLowerCase().replace(/^www\./, ""); } catch { continue; }
    if (blocked.some((domain) => host === domain || host.endsWith("." + domain))) return true;
  }
  if (settings.blockInvites && /(discord\.gg\/|discord(?:app)?\.com\/invite\/)/i.test(content)) return true;
  return false;
}

function findViolation(message, settings) {
  const content = message.content || "";
  const lower = content.toLowerCase();
  const blocked = (settings.blockedWords || []).map((word) => String(word).trim().toLowerCase()).filter(Boolean).find((word) => lower.includes(word));
  if (blocked) return "Blocked word or phrase";
  if ((settings.links?.enabled || settings.blockInvites) && hasBlockedLink(content, settings)) return "Blocked link or invite";
  if (settings.mentions?.enabled && message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 1 : 0) > Number(settings.mentions.max ?? 5)) return "Excessive mentions";

  const caps = settings.caps || {};
  const letters = content.match(/[a-z]/gi) || [];
  const uppercase = content.match(/[A-Z]/g) || [];
  if (caps.enabled && letters.length >= Number(caps.minLetters ?? 12) && uppercase.length / letters.length >= Number(caps.ratio ?? 0.75)) return "Excessive capital letters";

  const emoji = settings.emoji || {};
  if (emoji.enabled && countEmoji(content) > Number(emoji.max ?? 10)) return "Emoji spam";

  const spam = settings.spam || {};
  if (spam.enabled) {
    const key = message.guild.id + ":" + message.author.id;
    const now = Date.now();
    const windowMs = Math.max(2, Math.min(30, Number(spam.windowSeconds ?? 7))) * 1000;
    const bucket = (userBuckets.get(key) || []).filter((time) => now - time < windowMs);
    bucket.push(now);
    userBuckets.set(key, bucket);
    if (spam.enabled && bucket.length > Math.max(2, Math.min(20, Number(spam.maxMessages ?? 5)))) return "Message flooding";
    if (spam.duplicateEnabled) {
      const duplicateKey = key + ":" + content.toLowerCase().trim().slice(0, 300);
      const duplicates = (duplicateBuckets.get(duplicateKey) || []).filter((time) => now - time < windowMs);
      duplicates.push(now);
      duplicateBuckets.set(duplicateKey, duplicates);
      if (duplicates.length >= Math.max(2, Math.min(10, Number(spam.duplicateLimit ?? 3)))) return "Repeated messages";
    }
  }
  return null;
}

async function recordViolation(message, rule, settings) {
  const key = message.guild.id + ":" + message.author.id;
  const now = Date.now();
  if (now - (lastAction.get(key) || 0) < 5000) return;
  lastAction.set(key, now);

  let action = "flagged";
  const permissions = message.guild.members.me?.permissions;
  if (settings.deleteMessage !== false && permissions?.has(PermissionsBitField.Flags.ManageMessages)) {
    try {
      await message.delete();
      action = "deleted";
    } catch {
      action = "flagged (message deletion failed)";
    }
  }

  const seconds = Math.max(0, Math.min(3600, Number(settings.timeoutSeconds || 0)));
  if (seconds >= 5 && message.member?.moderatable && message.guild.members.me?.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
    await message.member.timeout(seconds * 1000, "Chryna AutoMod: " + rule).then(() => { action += " + timed out"; }).catch(() => {});
  }

  await getPool().query(
    "INSERT INTO automod_events (guild_id,user_id,channel_id,rule,action) VALUES ($1,$2,$3,$4,$5)",
    [message.guild.id, message.author.id, message.channel.id, rule, action]
  ).catch((error) => console.error("[Chryna] AutoMod event write failed:", error.message));

  if (settings.logChannelId) {
    const channel = await message.guild.channels.fetch(settings.logChannelId).catch(() => null);
    if (channel?.isTextBased() && channel.isSendable()) {
      const embed = new EmbedBuilder()
        .setColor(0xE5A04B)
        .setTitle("AutoMod action")
        .setDescription("A message from <@" + message.author.id + "> was flagged.")
        .addFields(
          { name: "Rule", value: rule, inline: true },
          { name: "Action", value: action, inline: true },
          { name: "Channel", value: "<#" + message.channel.id + ">", inline: true }
        )
        .setTimestamp();
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
}

function attachAutoMod(client) {
  client.on(Events.MessageCreate, (message) => {
    void (async () => {
      if (!message.guild || message.author.bot || !message.content || !message.member) return;
      const settings = await getAutoModSettings(message.guild.id);
      if (!settings?.enabled) return;
      if (message.member.permissions.has(PermissionsBitField.Flags.Administrator) || message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) return;
      if ((settings.exemptRoleIds || []).some((id) => message.member.roles.cache.has(id))) return;
      if ((settings.exemptChannelIds || []).includes(message.channel.id)) return;
      const violation = findViolation(message, settings);
      if (violation) await recordViolation(message, violation, settings);
    })().catch((error) => console.error("[Chryna] AutoMod processing failed:", error.message));
  });

  const cleanup = setInterval(() => {
    getPool().query("DELETE FROM automod_events WHERE created_at < NOW() - INTERVAL '30 days'").catch((error) => {
      console.error("[Chryna] AutoMod history cleanup failed:", error.message);
    });
    const cutoff = Date.now() - 60000;
    for (const [key, times] of userBuckets) {
      const fresh = times.filter((time) => time > cutoff);
      if (fresh.length) userBuckets.set(key, fresh); else userBuckets.delete(key);
    }
    for (const [key, times] of duplicateBuckets) {
      const fresh = times.filter((time) => time > cutoff);
      if (fresh.length) duplicateBuckets.set(key, fresh); else duplicateBuckets.delete(key);
    }
    for (const [key, time] of lastAction) if (time < cutoff) lastAction.delete(key);
    for (const [key, value] of settingsCache) if (Date.now() - value.loadedAt > 60000) settingsCache.delete(key);
  }, 60 * 60 * 1000);
  if (cleanup.unref) cleanup.unref();
}

module.exports = { attachAutoMod, findViolation };
