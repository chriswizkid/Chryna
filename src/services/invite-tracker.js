const { Events } = require("discord.js");
const { getDatabase } = require("../database/postgres");
const { sendMemberMessage } = require("./member-messages");

const snapshots = new Map();
const guildQueues = new Map();

function serialiseGuild(guildId, task) {
  const previous = guildQueues.get(guildId) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  guildQueues.set(guildId, next);
  return next.finally(() => {
    if (guildQueues.get(guildId) === next) guildQueues.delete(guildId);
  });
}

async function inviteTrackingEnabled(guildId) {
  const config = await getDatabase().collection("guild_configs").findOne({ guildId });
  return Boolean(config?.inviteTracking?.enabled);
}

async function refreshSnapshot(guild) {
  try {
    if (!(await inviteTrackingEnabled(guild.id))) {
      snapshots.delete(guild.id);
      return;
    }
    const invites = await guild.invites.fetch();
    snapshots.set(guild.id, new Map(invites.map((invite) => [invite.code, invite.uses || 0])));
  } catch (error) {
    snapshots.delete(guild.id);
    console.warn("[Chryna] Invite snapshot unavailable in " + guild.id + ":", error.message);
  }
}

function attachInviteTracker(client) {
  client.once(Events.ClientReady, async (readyClient) => {
    await Promise.all(readyClient.guilds.cache.map((guild) => refreshSnapshot(guild)));
  });

  // Dashboard changes can enable or disable tracking while the bot is running.
  // Refresh periodically so newly enabled servers get an invite snapshot without a restart.
  const snapshotTimer = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      void refreshSnapshot(guild);
    }
  }, 5 * 60 * 1000);
  if (snapshotTimer.unref) snapshotTimer.unref();

  client.on(Events.GuildCreate, (guild) => {
    void refreshSnapshot(guild);
  });

  client.on(Events.InviteCreate, (invite) => {
    if (!invite.guild) return;
    const current = snapshots.get(invite.guild.id);
    if (!current) return;
    current.set(invite.code, invite.uses || 0);
  });

  client.on(Events.InviteDelete, (invite) => {
    if (!invite.guild) return;
    snapshots.get(invite.guild.id)?.delete(invite.code);
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void serialiseGuild(member.guild.id, async () => {
      let inviterId = null;
      if (await inviteTrackingEnabled(member.guild.id)) {
        const previous = snapshots.get(member.guild.id);
        try {
          const currentInvites = await member.guild.invites.fetch();
          const usedInvite = previous
            ? currentInvites.find((invite) => (invite.uses || 0) > (previous.get(invite.code) || 0))
            : null;
          inviterId = usedInvite?.inviter?.id || null;
          snapshots.set(member.guild.id, new Map(currentInvites.map((invite) => [invite.code, invite.uses || 0])));
        } catch (error) {
          console.warn("[Chryna] Could not identify the invite used in " + member.guild.id + ":", error.message);
        }

        await getDatabase().collection("invite_events").updateOne(
          { guildId: member.guild.id, memberId: member.id },
          {
            $set: {
              guildId: member.guild.id,
              memberId: member.id,
              inviterId,
              isBot: member.user.bot,
              joinedAt: new Date(),
              leftAt: null
            }
          },
          { upsert: true }
        );
      }
      await sendMemberMessage(member, "welcome", inviterId);
    }).catch((error) => console.error("[Chryna] Member join processing failed:", error));
  });

  client.on(Events.GuildMemberRemove, (member) => {
    void (async () => {
      let inviterId = null;
      if (await inviteTrackingEnabled(member.guild.id)) {
        const collection = getDatabase().collection("invite_events");
        const record = await collection.findOne({ guildId: member.guild.id, memberId: member.id });
        inviterId = record?.inviterId || null;
        await collection.updateOne(
          { guildId: member.guild.id, memberId: member.id },
          { $set: { leftAt: new Date() } }
        );
      }
      await sendMemberMessage(member, "goodbye", inviterId);
    })().catch((error) => console.error("[Chryna] Member leave processing failed:", error));
  });
}

module.exports = { attachInviteTracker, refreshSnapshot };
