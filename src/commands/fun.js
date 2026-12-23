const { EmbedBuilder } = require("discord.js");

const PROMPT_ENDPOINTS = Object.freeze({
  truth: "https://api.truthordarebot.xyz/v1/truth",
  dare: "https://api.truthordarebot.xyz/api/dare",
  wyr: "https://api.truthordarebot.xyz/api/wyr",
  nhie: "https://api.truthordarebot.xyz/api/nhie"
});

const SAFE_FALLBACKS = Object.freeze({
  truth: [
    "What is a small thing that instantly improves your day?",
    "What is a harmless habit you have that most people do not know about?",
    "What is the funniest misunderstanding you have ever had?",
    "Which song do you secretly know almost every word to?",
    "What is one skill you would love to learn?"
  ],
  dare: [
    "Speak in a dramatic movie-trailer voice for your next three messages.",
    "Describe your day using only five words.",
    "Send a compliment to someone in the group.",
    "Use three random emojis in your next sentence.",
    "Invent a name for a completely imaginary holiday."
  ],
  wyr: [
    "Would you rather explore the ocean or outer space?",
    "Would you rather be able to speak every language or play every instrument?",
    "Would you rather have a photographic memory or unlimited creativity?",
    "Would you rather visit the past for one day or the future for one day?",
    "Would you rather live in a treehouse or a houseboat?"
  ],
  nhie: [
    "Never have I ever forgotten why I walked into a room.",
    "Never have I ever waved back at someone who was waving at another person.",
    "Never have I ever laughed at the wrong moment.",
    "Never have I ever spent ages choosing what to watch and then watched nothing.",
    "Never have I ever talked to a pet as if it could fully understand me."
  ]
});

const UNSAFE_PROMPT = /\b(?:self[- ]?harm|suicid\w*|cut yourself|hurt yourself|drink alcohol|consume alcohol|smok(?:e|ing)|vape|marijuana|cannabis|weed|drug\w*|pills|take medication|strangl\w*|chok\w*|hold your breath|jump from|climb (?:a|the)|run into (?:the )?road|traffic|moving vehicle|fight someone|hit someone|punch someone|weapon|knife|firearm|nude|undress|sexual|sexually|genitals|send (?:a )?(?:nude|private) photo)\b/i;

const lastPromptAt = new Map();
let nextApiRequestAt = 0;

function choose(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function isSafePrompt(value) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.length <= 1500 && !UNSAFE_PROMPT.test(value);
}

async function waitForApiSlot() {
  const now = Date.now();
  const waitMs = Math.max(0, nextApiRequestAt - now);
  nextApiRequestAt = Math.max(now, nextApiRequestAt) + 1100;
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

async function fetchPrompt(type) {
  const endpoint = PROMPT_ENDPOINTS[type];
  if (!endpoint) return choose(SAFE_FALLBACKS[type]);

  try {
    await waitForApiSlot();
    const response = await fetch(`${endpoint}?rating=pg`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) throw new Error(`Prompt API returned HTTP ${response.status}`);

    const payload = await response.json();
    const question = typeof payload?.question === "string" ? payload.question.trim() : "";
    const rating = String(payload?.rating || "PG").toUpperCase();

    if (rating !== "PG" || !isSafePrompt(question)) {
      throw new Error("Prompt was empty, non-PG, or did not pass the safety filter.");
    }
    return question;
  } catch (error) {
    console.warn(`[Chryna] Using a local ${type} prompt:`, error.message);
    return choose(SAFE_FALLBACKS[type]);
  }
}

function getInvoker(context) {
  return context.user;
}

function getTarget(context, optionName = "user") {
  if (context.interaction) return context.interaction.options.getUser(optionName);
  return context.message.mentions.users.first() || null;
}

function registerFunCommands(registerCommand) {
  const promptCommands = [
    ["truth", "Get a random PG truth prompt.", "truth"],
    ["dare", "Get a random safe PG dare prompt.", "dare"],
    ["tod", "Get a random truth or dare prompt.", "tod"],
    ["wyr", "Get a Would You Rather prompt.", "wyr"],
    ["nhie", "Get a Never Have I Ever prompt.", "nhie"],
    ["random", "Get a random PG party-game prompt.", "random"]
  ];

  for (const [name, description, type] of promptCommands) {
    registerCommand({
      name,
      aliases: name === "wyr" ? ["wouldyourather"] : name === "nhie" ? ["neverhaveiever"] : [],
      description,
      category: "Fun & Social",
      execute: async (context) => {
        const invoker = getInvoker(context);
        const cooldownKey = `${context.guild.id}:${invoker.id}:${type}`;
        const now = Date.now();
        const until = lastPromptAt.get(cooldownKey) || 0;
        if (until > now) {
          return context.reply(`Please wait ${Math.ceil((until - now) / 1000)} seconds before requesting another prompt.`);
        }
        lastPromptAt.set(cooldownKey, now + 5000);

        const selected = type === "tod"
          ? (Math.random() < 0.5 ? "truth" : "dare")
          : type === "random"
            ? choose(["truth", "dare", "wyr", "nhie"])
            : type;

        const question = await fetchPrompt(selected);
        const titles = {
          truth: "Truth",
          dare: "Dare",
          wyr: "Would You Rather",
          nhie: "Never Have I Ever"
        };
        const embed = new EmbedBuilder()
          .setColor(0x8174F2)
          .setAuthor({
            name: invoker.username,
            iconURL: invoker.displayAvatarURL({ size: 128 })
          })
          .setTitle(titles[selected])
          .setDescription(question)
          .setFooter({ text: "PG prompts • Chryna" })
          .setTimestamp();

        return context.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      }
    });
  }

  const gifCommands = [
    ["kiss", "Send a friendly kiss reaction to a mentioned member.", "kiss", "kissed"],
    ["hug", "Send a friendly hug reaction to a mentioned member.", "hug", "hugged"],
    ["slap", "Send a cartoon slap reaction to a mentioned member.", "slapped"]
  ];

  for (const [name, description, reaction, verb] of gifCommands) {
    registerCommand({
      name,
      description,
      category: "Fun & Social",
      configureSlash: (builder) => builder.addUserOption((option) =>
        option.setName("user").setDescription("Who should receive the reaction?").setRequired(true)
      ),
      execute: async (context) => {
        const target = getTarget(context);
        if (!target) return context.reply(`Mention someone to use ${name}.`);
        if (target.bot) return context.reply("Choose a person rather than a bot.");
        const invoker = getInvoker(context);

        let imageUrl;
        try {
          const response = await fetch(`https://api.otakugifs.xyz/gif?reaction=${reaction}`, {
            signal: AbortSignal.timeout(7000),
            headers: { accept: "application/json" }
          });
          if (response.ok) {
            const payload = await response.json();
            if (typeof payload?.url === "string" && payload.url.startsWith("https://")) {
              imageUrl = payload.url;
            }
          }
        } catch (error) {
          console.warn(`[Chryna] ${name} GIF lookup failed:`, error.message);
        }

        const embed = new EmbedBuilder().setColor(0xE58AB5).setTimestamp();
        if (imageUrl) embed.setImage(imageUrl);
        return context.reply({
          content: `${invoker} ${verb} ${target}!`,
          ...(imageUrl ? { embeds: [embed] } : {}),
          allowedMentions: { users: [invoker.id, target.id] }
        });
      }
    });
  }

  registerCommand({
    name: "coinflip",
    description: "Flip a coin.",
    category: "Fun & Social",
    execute: async ({ reply }) => reply(Math.random() < 0.5 ? "🪙 **Heads!**" : "🪙 **Tails!**")
  });

  registerCommand({
    name: "ship",
    description: "Generate a fun compatibility score for two members.",
    category: "Fun & Social",
    configureSlash: (builder) => builder
      .addUserOption((option) => option.setName("first").setDescription("First member").setRequired(true))
      .addUserOption((option) => option.setName("second").setDescription("Second member").setRequired(true)),
    execute: async (context) => {
      let first;
      let second;
      if (context.interaction) {
        first = context.interaction.options.getUser("first");
        second = context.interaction.options.getUser("second");
      } else {
        const users = [...context.message.mentions.users.values()].filter((user) => !user.bot);
        first = users[0];
        second = users[1];
      }
      if (!first || !second) return context.reply("Usage: -ship @first @second");
      if (first.id === second.id) return context.reply("Choose two different members.");

      const score = Math.floor(Math.random() * 101);
      const verdict = score >= 90 ? "Perfect match" :
        score >= 75 ? "Pretty strong" :
          score >= 50 ? "Could be a good team" :
            score >= 25 ? "The math is struggling" : "Not the strongest match";

      const embed = new EmbedBuilder()
        .setColor(0xE58AB5)
        .setTitle("💘 Chryna Ship Meter")
        .setDescription(`${first} + ${second}\n\n**Compatibility: ${score}%**\n${verdict}`)
        .setTimestamp();

      return context.reply({
        embeds: [embed],
        allowedMentions: { users: [first.id, second.id] }
      });
    }
  });
}

module.exports = registerFunCommands;
