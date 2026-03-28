import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
} from "discord.js";

const token = process.env.TICKET_BOT_TOKEN;
if (!token) {
  console.error("[FEHLER] TICKET_BOT_TOKEN ist nicht gesetzt!");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
  ],
  partials: [Partials.Channel],
});

const commands = [
  new SlashCommandBuilder()
    .setName("setup-tickets")
    .setDescription("Sendet das Ticket-System-Embed in diesen Kanal")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map((cmd) => cmd.toJSON());

async function registerCommands(clientId, guildId) {
  const rest = new REST({ version: "10" }).setToken(token);
  try {
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
    console.log(`[OK] Slash-Commands registriert für Server: ${guildId}`);
  } catch (err) {
    console.error("[FEHLER] Commands konnten nicht registriert werden:", err.message);
  }
}

const CATEGORY_MAP = {
  "Buy Ticket": "Buy Ticket",
  "Support Ticket": "Support Ticket",
  "Claim Ticket": "Claim Ticket",
  "Cutting Ticket": "Cutter Ticket",
};

function buildTicketEmbed() {
  return new EmbedBuilder()
    .setTitle("🎫 Ticket System")
    .setDescription(
      "Wähle die passende Ticket-Kategorie und klicke auf den Button!\n\n" +
      "🛒 **Buy Ticket** – Du möchtest etwas kaufen\n" +
      "🔧 **Support Ticket** – Du brauchst Hilfe oder Support\n" +
      "📦 **Claim Ticket** – Du möchtest etwas beanspruchen\n" +
      "✂️ **Cutting Ticket** – Du möchtest ein Cutting\n\n" +
      "**Bitte beachte:**\n" +
      "• Öffne nur ein Ticket pro Anliegen\n" +
      "• Beschreibe dein Anliegen so genau wie möglich\n" +
      "• Sei geduldig – unser Team meldet sich"
    )
    .setColor(0x2b2d31)
    .setFooter({ text: "Ticket System" })
    .setTimestamp();
}

function buildTicketButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket_buy").setLabel("Buy Ticket").setEmoji("🛒").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("ticket_support").setLabel("Support Ticket").setEmoji("🔧").setStyle(ButtonStyle.Primary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket_claim").setLabel("Claim Ticket").setEmoji("📦").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket_cutting").setLabel("Cutting Ticket").setEmoji("✂️").setStyle(ButtonStyle.Danger)
    ),
  ];
}

async function createTicket(interaction, category) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guild = interaction.guild;
    const member = interaction.member;
    if (!guild || !member) {
      return interaction.editReply("❌ Serverfehler – bitte nochmal versuchen.");
    }

    const channelName = `ticket-${member.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "")}`;

    const existing = guild.channels.cache.find(
      (ch) => ch.name === channelName && ch.type === ChannelType.GuildText
    );
    if (existing) {
      return interaction.editReply(`❌ Du hast bereits ein offenes Ticket: <#${existing.id}>`);
    }

    const categoryName = CATEGORY_MAP[category] ?? category;
    const parentCategory = guild.channels.cache.find(
      (ch) => ch.type === ChannelType.GuildCategory && ch.name.toLowerCase() === categoryName.toLowerCase()
    );

    if (!parentCategory) {
      console.warn(`[WARN] Kategorie nicht gefunden: "${categoryName}" – Ticket ohne Kategorie erstellt.`);
    }

    const ticketChannel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: parentCategory?.id ?? null,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
      ],
    });

    const closeRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ticket_close")
        .setLabel("Ticket schließen")
        .setEmoji("🔒")
        .setStyle(ButtonStyle.Danger)
    );

    await ticketChannel.send({
      content: `${member}`,
      embeds: [
        new EmbedBuilder()
          .setTitle(`🎫 ${category}`)
          .setDescription(
            `Hallo ${member}, willkommen in deinem Ticket!\n\n` +
            `Bitte beschreibe dein Anliegen so genau wie möglich.\n` +
            `Unser Team meldet sich so schnell wie möglich.`
          )
          .setColor(0x2b2d31)
          .setFooter({ text: "Ticket System" })
          .setTimestamp(),
      ],
      components: [closeRow],
    });

    await interaction.editReply(`✅ Dein Ticket wurde erstellt: <#${ticketChannel.id}>`);
  } catch (err) {
    console.error(`[FEHLER] createTicket (${category}):`, err.message);
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply("❌ Fehler beim Erstellen des Tickets. Bitte kontaktiere einen Admin.");
      } else {
        await interaction.reply({ content: "❌ Fehler beim Erstellen des Tickets.", flags: MessageFlags.Ephemeral });
      }
    } catch (_) {}
  }
}

async function closeTicket(interaction) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const channel = interaction.channel;
    const guild = interaction.guild;
    if (!channel || !guild) {
      return interaction.editReply("❌ Kanal nicht gefunden.");
    }

    await interaction.editReply("🔒 Ticket wird geschlossen und Transkript wird erstellt...");

    try {
      const allMessages = [];
      let lastId;
      while (true) {
        const fetched = await channel.messages.fetch({ limit: 100, before: lastId });
        if (fetched.size === 0) break;
        fetched.forEach((msg) => {
          const time = msg.createdAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
          const content = msg.content || (msg.embeds.length > 0 ? "[Embed]" : "[Anhang]");
          allMessages.push(`[${time}] ${msg.author.tag}: ${content}`);
        });
        lastId = fetched.last()?.id;
        if (fetched.size < 100) break;
      }
      allMessages.reverse();

      const logChannel = guild.channels.cache.find(
        (ch) => ch.name === "ticket-logs" && ch.type === ChannelType.GuildText
      );

      if (logChannel) {
        const logEmbed = new EmbedBuilder()
          .setTitle("📋 Ticket Transkript")
          .setColor(0x5865f2)
          .addFields(
            { name: "Kanal", value: channel.name, inline: true },
            { name: "Geschlossen von", value: interaction.user.tag, inline: true },
            { name: "Datum", value: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), inline: true }
          )
          .setFooter({ text: "Ticket System" })
          .setTimestamp();

        await logChannel.send({
          embeds: [logEmbed],
          files: [
            {
              attachment: Buffer.from(allMessages.join("\n") || "(Keine Nachrichten)", "utf-8"),
              name: `${channel.name}.txt`,
            },
          ],
        });
      } else {
        console.warn("[WARN] #ticket-logs Kanal nicht gefunden.");
      }
    } catch (err) {
      console.error("[FEHLER] Transkript:", err.message);
    }

    setTimeout(() => channel.delete("Ticket geschlossen").catch(console.error), 3000);
  } catch (err) {
    console.error("[FEHLER] closeTicket:", err.message);
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply("❌ Fehler beim Schließen des Tickets.");
      } else {
        await interaction.reply({ content: "❌ Fehler beim Schließen.", flags: MessageFlags.Ephemeral });
      }
    } catch (_) {}
  }
}

client.once("clientReady", async () => {
  console.log(`[OK] Bot online: ${client.user.tag}`);
  for (const [guildId] of client.guilds.cache) {
    await registerCommands(client.user.id, guildId);
  }
});

client.on("guildCreate", async (guild) => {
  await registerCommands(client.user.id, guild.id);
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === "setup-tickets") {
      await interaction.reply({ content: "✅ Ticket-System wird gesendet...", flags: MessageFlags.Ephemeral });
      await interaction.channel.send({ embeds: [buildTicketEmbed()], components: buildTicketButtons() });
      return;
    }

    if (interaction.isButton()) {
      switch (interaction.customId) {
        case "ticket_buy":     await createTicket(interaction, "Buy Ticket"); break;
        case "ticket_support": await createTicket(interaction, "Support Ticket"); break;
        case "ticket_claim":   await createTicket(interaction, "Claim Ticket"); break;
        case "ticket_cutting": await createTicket(interaction, "Cutting Ticket"); break;
        case "ticket_close":   await closeTicket(interaction); break;
      }
    }
  } catch (err) {
    console.error("[FEHLER] interactionCreate:", err.message);
  }
});

client.login(token).catch((err) => {
  console.error("[FEHLER] Login fehlgeschlagen:", err.message);
  process.exit(1);
});
