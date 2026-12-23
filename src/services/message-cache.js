const { Events } = require("discord.js");

const deletedMessages = new Map();
const editedMessages = new Map();
const afkUsers = new Map();
const MAX_HISTORY = 10;

function pushHistory(map, channelId, entry) {
  const history = map.get(channelId) || [];
  history.unshift(entry);
  map.set(channelId, history.slice(0, MAX_HISTORY));
}

function attachMessageCache(client) {
  client.on(Events.MessageDelete, async (message) => {
    try {
      if (message.partial) message = await message.fetch();
      if (!message.guild || !message.author || message.author.bot) return;
      pushHistory(deletedMessages, message.channelId, {
        authorId: message.author.id,
        authorTag: message.author.tag || message.author.username,
        content: message.content || "",
        attachments: [...message.attachments.values()].map((item) => item.url),
        time: new Date()
      });
    } catch (error) {
      console.warn("[Chryna] Could not cache a deleted message:", error.message);
    }
  });

  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    try {
      if (oldMessage.partial) oldMessage = await oldMessage.fetch();
      if (newMessage.partial) newMessage = await newMessage.fetch();
      if (!newMessage.guild || !newMessage.author || newMessage.author.bot) return;
      if (oldMessage.content === newMessage.content) return;
      editedMessages.set(newMessage.channelId, {
        authorId: newMessage.author.id,
        authorTag: newMessage.author.tag || newMessage.author.username,
        oldContent: oldMessage.content || "(content unavailable)",
        newContent: newMessage.content || "(content unavailable)",
        time: new Date()
      });
    } catch (error) {
      console.warn("[Chryna] Could not cache an edited message:", error.message);
    }
  });
}

function handleAfkMessage(message) {
  if (!message.guild || message.author.bot) return null;
  const ownKey = message.guild.id + ":" + message.author.id;
  const ownAfk = afkUsers.get(ownKey);
  if (ownAfk) {
    afkUsers.delete(ownKey);
    return message.reply("Welcome back! Your AFK status has been cleared.").catch(() => {});
  }

  const mentioned = [...message.mentions.users.values()].filter((user) => !user.bot);
  const notices = mentioned
    .map((user) => ({ user, status: afkUsers.get(message.guild.id + ":" + user.id) }))
    .filter((item) => item.status)
    .slice(0, 5);
  if (!notices.length) return null;

  const text = notices.map((item) => {
    const since = Math.floor(item.status.since / 1000);
    return item.user.username + " is AFK" +
      (item.status.reason ? ": " + item.status.reason : "") +
      " • <t:" + since + ":R>";
  }).join("\n");

  return message.reply({
    content: text,
    allowedMentions: { users: notices.map((item) => item.user.id), parse: [] }
  }).catch(() => {});
}

module.exports = {
  attachMessageCache,
  deletedMessages,
  editedMessages,
  afkUsers,
  handleAfkMessage
};
