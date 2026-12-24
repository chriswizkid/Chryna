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

async function refreshSnapshot(guild) {
  try {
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

  client.on(Events.GuildCreate, (guild) => {
    void refreshSnapshot(guild);
  });

  client.on(Events.InviteCreate, (invite) => {
    if (!invite.guild) return;
    const current = snapshots.get(invite.guild.id) || new Map();
    current.set(invite.code, invite.uses || 0);
    snapshots.set(invite.guild.id, current);
  });

  client.on(Events.InviteDelete, (invite) => {
    if (!invite.guild) return;
    snapshots.get(invite.guild.id)?.delete(invite.code);
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void serialiseGuild(member.guild.id, async () => {
      const guild = member.guild;
      const previous = snapshots.get(guild.id);
      let inviterId = null;

      try {
        const currentInvites = await guild.invites.fetch();
        const usedInvite = previous
          ? currentInvites.find((invite) => (invite.uses || 0) > (previous.get(invite.code) || 0))
          : null;
        inviterId = usedInvite?.inviter?.id || null;
        snapshots.set(guild.id, new Map(currentInvites.map((invite) => [invite.code, invite.uses || 0])));
      } catch (error) {
        console.warn("[Chryna] Could not identify the invite used in " + guild.id + ":", error.message);
      }

      await getDatabase().collection("invite_events").updateOne(
        { guildId: guild.id, memberId: member.id },
        {
          $set: {
            guildId: guild.id,
            memberId: member.id,
            inviterId,
            isBot: member.user.bot,
            joinedAt: new Date(),
            leftAt: null
          }
        },
        { upsert: true }
      );
      await sendMemberMessage(member, "welcome", inviterId);
    }).catch((error) => console.error("[Chryna] Invite join tracking failed:", error));
  });

  client.on(Events.GuildMemberRemove, (member) => {
    void (async () => {
      const collection = getDatabase().collection("invite_events");
      const record = await collection.findOne({ guildId: member.guild.id, memberId: member.id });
      await sendMemberMessage(member, "goodbye", record?.inviterId || null);
      await collection.updateOne(
        { guildId: member.guild.id, memberId: member.id },
        { $set: { leftAt: new Date() } }
      );
    })().catch((error) => console.error("[Chryna] Invite leave tracking failed:", error));
  });
}

module.exports = { attachInviteTracker, refreshSnapshot };
