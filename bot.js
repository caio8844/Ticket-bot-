import "dotenv/config";
import {
  Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits,
  MessageFlags, REST, Routes, SlashCommandBuilder,
} from "discord.js";

const token = process.env.TICKET_BOT_TOKEN;
if (!token) { console.error("[FEHLER] TICKET_BOT_TOKEN nicht gesetzt!"); process.exit(1); }

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages], partials: [Partials.Channel] });
const commands = [new SlashCommandBuilder().setName("setup-tickets").setDescription("Sendet das Ticket-System-Embed").setDefaultMemberPermissions(PermissionFlagsBits.Administrator)].map(c => c.toJSON());

async function registerCommands(clientId, guildId) {
  const rest = new REST({ version: "10" }).setToken(token);
  try { await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands }); console.log(`[OK] Commands registriert: ${guildId}`); }
  catch (err) { console.error("[FEHLER]", err.message); }
}

const CATEGORY_MAP = { "Buy Ticket": "Buy Ticket", "Support Ticket": "Support Ticket", "Claim Ticket": "Claim Ticket", "Cutting Ticket": "Cutter Ticket" };

function buildTicketEmbed() {
  return new EmbedBuilder().setTitle("🎫 Ticket System").setDescription("Wähle die passende Ticket-Kategorie und klicke auf den Button!\n\n🛒 **Buy Ticket** – Du möchtest etwas kaufen\n🔧 **Support Ticket** – Du brauchst Hilfe oder Support\n📦 **Claim Ticket** – Du möchtest etwas beanspruchen\n✂️ **Cutting Ticket** – Du möchtest ein Cutting\n\n**Bitte beachte:**\n• Öffne nur ein Ticket pro Anliegen\n• Beschreibe dein Anliegen so genau wie möglich\n• Sei geduldig – unser Team meldet sich").setColor(0x2b2d31).setFooter({ text: "Ticket System" }).setTimestamp();
}

function buildTicketButtons() {
  return [
    new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket_buy").setLabel("Buy Ticket").setEmoji("🛒").setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId("ticket_support").setLabel("Support Ticket").setEmoji("🔧").setStyle(ButtonStyle.Primary)),
    new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket_claim").setLabel("Claim Ticket").setEmoji("📦").setStyle(ButtonStyle.Secondary), new ButtonBuilder().setCustomId("ticket_cutting").setLabel("Cutting Ticket").setEmoji("✂️").setStyle(ButtonStyle.Danger)),
  ];
}

async function createTicket(interaction, category) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guild = interaction.guild; const member = interaction.member;
  if (!guild || !member) return interaction.editReply("❌ Fehler.");
  const channelName = `ticket-${member.user.username}`;
  const existing = guild.channels.cache.find(ch => ch.name === channelName.toLowerCase() && ch.type === ChannelType.GuildText);
  if (existing) return interaction.editReply(`❌ Du hast bereits ein offenes Ticket: <#${existing.id}>`);
  const parentCategory = guild.channels.cache.find(ch => ch.type === ChannelType.GuildCategory && ch.name.toLowerCase() === (CATEGORY_MAP[category] ?? category).toLowerCase());
  const ticketChannel = await guild.channels.create({ name: channelName, type: ChannelType.GuildText, parent: parentCategory?.id ?? null, permissionOverwrites: [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }] });
  await ticketChannel.send({ content: `${member}`, embeds: [new EmbedBuilder().setTitle(`🎫 ${category}`).setDescription(`Hallo ${member}, willkommen in
