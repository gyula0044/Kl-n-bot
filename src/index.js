require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, UserSelectMenuBuilder
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(__dirname, "..", "data", "clans.json"));
if (!TOKEN || !GUILD_ID) { console.error("Hiányzó DISCORD_TOKEN vagy GUILD_ID."); process.exit(1); }

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

function loadData() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "{}\n", "utf8");
    const value = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (e) { console.error("Nem olvasható a clans.json:", e); process.exit(1); }
}
let clans = loadData();
function saveData() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(clans, null, 2), "utf8");
  fs.renameSync(tmp, DATA_FILE);
}
function slug(s) {
  return s.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "-").replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase().slice(0, 40) || "klan";
}
const ownerClan = (g, u) => Object.values(clans).find(c => c.guildId === g && c.ownerId === u);
const memberClan = (g, u) => Object.values(clans).find(c => c.guildId === g && (c.ownerId === u || c.memberIds.includes(u)));
async function fail(i, msg) {
  const p = { content: "❌ " + msg, ephemeral: true };
  return i.deferred || i.replied ? i.followUp(p) : i.reply(p);
}
function panel() {
  const embed = new EmbedBuilder().setColor(0xD4AF37)
    .setTitle("⚔ ROB RUN HUNGARY | Klánkezelő panel")
    .setDescription("A gombokkal kezelheted a klánodat. Létrehozáskor automatikusan elkészül a rang, a klánrészleg, a privát chat és a voice rendszer.")
    .addFields(
      { name: "🛡 Klán létrehozása", value: "Saját klán és részleg létrehozása.", inline: true },
      { name: "➕ Tag meghívása", value: "Új tag felvétele.", inline: true },
      { name: "➖ Tag kirúgása", value: "Tag eltávolítása.", inline: true },
      { name: "📋 Klán információk", value: "Saját klán adatainak megtekintése.", inline: true },
      { name: "🗑 Klán feloszlatása", value: "A teljes klánrészleg törlése.", inline: true }
    ).setFooter({ text: "Rob Run Hungary • Klánkezelés" });
  return { embeds: [embed], components: [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("cp:create").setLabel("Klán létrehozása").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("cp:invite").setLabel("Tag meghívása").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cp:kick").setLabel("Tag kirúgása").setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("cp:info").setLabel("Klán információk").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("cp:disband").setLabel("Klán feloszlatása").setStyle(ButtonStyle.Danger)
    )
  ] };
}

async function createClan(guild, user, name) {
  if (name.length < 2 || name.length > 24) throw new Error("A klán neve 2 és 24 karakter közötti legyen.");
  if (memberClan(guild.id, user.id)) throw new Error("Már tagja vagy egy klánnak.");
  if (Object.values(clans).some(c => c.guildId === guild.id && slug(c.name) === slug(name))) throw new Error("Már létezik ilyen nevű klán.");
  let role, category, chat, lobby;
  try {
    role = await guild.roles.create({ name: name + " klán tag", color: 0xD4AF37, reason: "Klán létrehozása: " + name });
    const bot = await guild.members.fetchMe();
    category = await guild.channels.create({
      name: name + " klán részleg", type: ChannelType.GuildCategory,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel] },
        { id: role.id, allow: [PermissionFlagsBits.ViewChannel] },
        { id: user.id, allow: [PermissionFlagsBits.ViewChannel] },
        { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels] }
      ], reason: "Klán kategória: " + name
    });
    chat = await guild.channels.create({
      name: "💬・klán-chat", type: ChannelType.GuildText, parent: category.id,
      topic: name + " klán privát csevegője.",
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
        { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }
      ], reason: "Klán chat: " + name
    });
    lobby = await guild.channels.create({
      name: "➕・voice-szoba-létrehozó", type: ChannelType.GuildVoice, parent: category.id,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.Connect] },
        { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
        { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
        { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] }
      ], reason: "Voice szoba létrehozó: " + name
    });
    const owner = await guild.members.fetch(user.id);
    await owner.roles.add(role, "Klán létrehozója");
    clans[role.id] = {
      guildId: guild.id, name, roleId: role.id, categoryId: category.id,
      channelId: chat.id, lobbyVoiceId: lobby.id, tempVoiceIds: [],
      ownerId: user.id, memberIds: [], createdAt: new Date().toISOString()
    };
    saveData();
    return { role, category, chat, lobby };
  } catch (e) {
    for (const ch of [lobby, chat, category]) if (ch) await ch.delete("Klán létrehozás visszavonása").catch(() => null);
    if (role) await role.delete("Klán létrehozás visszavonása").catch(() => null);
    throw e;
  }
}
async function invite(guild, clan, user, inviter) {
  if (user.bot) throw new Error("Botot nem lehet klántagként meghívni.");
  if (user.id === clan.ownerId || clan.memberIds.includes(user.id)) throw new Error("Ez a felhasználó már tagja a klánnak.");
  if (memberClan(guild.id, user.id)) throw new Error("Ez a felhasználó már egy másik klán tagja.");
  const m = await guild.members.fetch(user.id).catch(() => null);
  const r = await guild.roles.fetch(clan.roleId).catch(() => null);
  if (!m || !r) throw new Error("A tag vagy a klánrang nem található ezen a szerveren.");
  await m.roles.add(r, "Meghívás a(z) " + clan.name + " klánba");
  clan.memberIds.push(user.id); saveData();
  const ch = await guild.channels.fetch(clan.channelId).catch(() => null);
  if (ch) await ch.send("⚔ Üdv a klánban, <@" + user.id + ">! Meghívott: <@" + inviter + ">.").catch(() => null);
}
async function kick(guild, clan, user) {
  if (user.id === clan.ownerId) throw new Error("A klánvezetőt nem lehet kirúgni.");
  if (!clan.memberIds.includes(user.id)) throw new Error("Ez a felhasználó nem tagja a klánodnak.");
  const m = await guild.members.fetch(user.id).catch(() => null);
  const r = await guild.roles.fetch(clan.roleId).catch(() => null);
  if (m && r) await m.roles.remove(r, "Eltávolítás a klánból");
  clan.memberIds = clan.memberIds.filter(id => id !== user.id); saveData();
  const ch = await guild.channels.fetch(clan.channelId).catch(() => null);
  if (ch) await ch.send("🚪 <@" + user.id + "> eltávolításra került a klánból.").catch(() => null);
}
async function disband(guild, clan) {
  const ids = [clan.categoryId, clan.channelId, clan.lobbyVoiceId, ...(clan.tempVoiceIds || [])].filter(Boolean);
  for (const id of new Set(ids)) {
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (ch) await ch.delete("Klán feloszlatása: " + clan.name).catch(() => null);
  }
  const role = await guild.roles.fetch(clan.roleId).catch(() => null);
  if (role) await role.delete("Klán feloszlatása: " + clan.name).catch(() => null);
  delete clans[clan.roleId]; saveData();
}
function clanEmbed(c) {
  return new EmbedBuilder().setColor(0xD4AF37).setTitle("⚔ " + c.name).addFields(
    { name: "Klánvezető", value: "<@" + c.ownerId + ">", inline: true },
    { name: "Klán rang", value: "<@&" + c.roleId + ">", inline: true },
    { name: "Klán kategória", value: "<#" + c.categoryId + ">", inline: true },
    { name: "Klán chat", value: "<#" + c.channelId + ">", inline: true },
    { name: "Voice belépő", value: "<#" + c.lobbyVoiceId + ">", inline: true },
    { name: "Tagok száma", value: String(c.memberIds.length) }
  );
}
function createdMessage(name, made) {
  return { embeds: [new EmbedBuilder().setColor(0xD4AF37).setTitle("⚔ Klán létrehozva!")
    .setDescription("Létrejött a **" + name + "** klán, a rang és a klánrészleg.")
    .addFields(
      { name: "Klán rang", value: "<@&" + made.role.id + ">", inline: true },
      { name: "Kategória", value: made.category.name, inline: true },
      { name: "Klán chat", value: "<#" + made.chat.id + ">", inline: true },
      { name: "Voice belépő", value: "<#" + made.lobby.id + ">", inline: true }
    )] };
}

client.once("ready", () => { console.log("Bejelentkezve: " + client.user.tag); console.log("Klán Bot elindult."); });

client.on("interactionCreate", async i => {
  if (i.guildId !== GUILD_ID) return;
  const guild = i.guild;
  try {
    if (i.isChatInputCommand()) {
      if (i.commandName === "klan-panel") return i.reply({ ...panel(), ephemeral: false });
      if (i.commandName === "klan-letrehozas") {
        await i.deferReply({ ephemeral: true });
        return i.editReply(createdMessage(i.options.getString("nev", true).trim(), await createClan(guild, i.user, i.options.getString("nev", true).trim())));
      }
      if (i.commandName === "klan-meghivo" || i.commandName === "klan-kirugas") {
        const c = ownerClan(guild.id, i.user.id);
        if (!c) return fail(i, "Csak a saját klánod vezetőjeként használhatod.");
        const u = i.options.getUser("tag", true);
        if (i.commandName === "klan-meghivo") { await invite(guild, c, u, i.user.id); return i.reply({ content: "✅ <@" + u.id + "> megkapta a klánrangot.", ephemeral: true }); }
        await kick(guild, c, u); return i.reply({ content: "✅ <@" + u.id + "> eltávolítva a klánból.", ephemeral: true });
      }
      if (i.commandName === "klan-feloszlatas") {
        const c = ownerClan(guild.id, i.user.id);
        if (!c) return fail(i, "A klánt csak a saját vezetője oszlathatja fel.");
        if (!i.options.getBoolean("megerosites", true)) return fail(i, "A feloszlatás megszakítva.");
        await i.deferReply({ ephemeral: true }); await disband(guild, c);
        return i.editReply("🗑️ A klán és a teljes klánrészleg törölve lett.");
      }
      if (i.commandName === "klan-info") {
        const c = memberClan(guild.id, i.user.id);
        if (!c) return fail(i, "Nem vagy klántag.");
        return i.reply({ embeds: [clanEmbed(c)], ephemeral: true });
      }
      if (i.commandName === "klan-lista") {
        if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return fail(i, "Ehhez szerveradmin jogosultság szükséges.");
        const list = Object.values(clans).filter(c => c.guildId === guild.id);
        return i.reply({ content: list.length ? list.map(c => "• **" + c.name + "** — <@" + c.ownerId + "> — <#" + c.categoryId + ">").join("\n") : "Jelenleg nincs klán.", ephemeral: true });
      }
    }
    if (i.isButton()) {
      if (i.customId === "cp:create") {
        const modal = new ModalBuilder().setCustomId("cm:create").setTitle("Új klán létrehozása");
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("name").setLabel("Klán neve").setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(24).setRequired(true)));
        return i.showModal(modal);
      }
      if (i.customId === "cp:invite" || i.customId === "cp:kick") {
        if (!ownerClan(guild.id, i.user.id)) return fail(i, "Ezt csak a saját klánod vezetőjeként használhatod.");
        const menu = new UserSelectMenuBuilder().setCustomId(i.customId === "cp:invite" ? "cs:invite" : "cs:kick")
          .setPlaceholder(i.customId === "cp:invite" ? "Válaszd ki a meghívandó tagot" : "Válaszd ki az eltávolítandó tagot").setMinValues(1).setMaxValues(1);
        return i.reply({ content: "Válaszd ki a Discord-tagot:", components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
      }
      if (i.customId === "cp:info") {
        const c = memberClan(guild.id, i.user.id);
        if (!c) return fail(i, "Nem vagy klántag.");
        return i.reply({ embeds: [clanEmbed(c)], ephemeral: true });
      }
      if (i.customId === "cp:disband") {
        if (!ownerClan(guild.id, i.user.id)) return fail(i, "Csak a saját klánod vezetőjeként használhatod.");
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("cp:confirm").setLabel("Igen, feloszlatom").setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId("cp:cancel").setLabel("Mégsem").setStyle(ButtonStyle.Secondary)
        );
        return i.reply({ content: "⚠️ Biztosan feloszlatod a klánodat? A rang, kategória és minden kláncsatorna törlődik.", components: [row], ephemeral: true });
      }
      if (i.customId === "cp:confirm") {
        const c = ownerClan(guild.id, i.user.id);
        if (!c) return fail(i, "Nem található a saját klánod.");
        await i.deferUpdate(); await disband(guild, c);
        return i.editReply({ content: "🗑️ A klán és a klánrészleg törölve lett.", components: [] });
      }
      if (i.customId === "cp:cancel") return i.update({ content: "A feloszlatás megszakítva.", components: [] });
    }
    if (i.isModalSubmit() && i.customId === "cm:create") {
      await i.deferReply({ ephemeral: true });
      const name = i.fields.getTextInputValue("name").trim();
      return i.editReply(createdMessage(name, await createClan(guild, i.user, name)));
    }
    if (i.isUserSelectMenu()) {
      const c = ownerClan(guild.id, i.user.id);
      if (!c) return fail(i, "Csak a saját klánod vezetőjeként használhatod.");
      const u = i.users.first();
      if (i.customId === "cs:invite") { await invite(guild, c, u, i.user.id); return i.update({ content: "✅ <@" + u.id + "> megkapta a klánrangot.", components: [] }); }
      if (i.customId === "cs:kick") { await kick(guild, c, u); return i.update({ content: "✅ <@" + u.id + "> eltávolítva a klánból.", components: [] }); }
    }
  } catch (e) {
    console.error("Klán bot hiba:", e);
    return fail(i, e.message || "Hiba történt. Ellenőrizd a bot jogosultságait.").catch(() => null);
  }
});

client.on("voiceStateUpdate", async (oldState, newState) => {
  try {
    if (newState.guild.id !== GUILD_ID) return;
    if (newState.channelId) {
      const c = Object.values(clans).find(x => x.guildId === newState.guild.id && x.lobbyVoiceId === newState.channelId);
      if (c) {
        const m = newState.member;
        const role = await newState.guild.roles.fetch(c.roleId).catch(() => null);
        if (!role || !m.roles.cache.has(role.id)) {
          await m.voice.disconnect("Csak az adott klán tagjai használhatják ezt a voice szobát.").catch(() => null);
        } else {
          const bot = await newState.guild.members.fetchMe();
          const temp = await newState.guild.channels.create({
            name: ("🔊・" + m.displayName).slice(0, 95), type: ChannelType.GuildVoice, parent: c.categoryId,
            permissionOverwrites: [
              { id: newState.guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.Connect] },
              { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
              { id: c.ownerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
              { id: bot.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] }
            ], reason: "Ideiglenes klán voice szoba: " + c.name
          });
          c.tempVoiceIds = c.tempVoiceIds || []; c.tempVoiceIds.push(temp.id); saveData();
          await m.voice.setChannel(temp).catch(async () => {
            await temp.delete("Nem sikerült áthelyezni a tagot").catch(() => null);
            c.tempVoiceIds = c.tempVoiceIds.filter(id => id !== temp.id); saveData();
          });
        }
      }
    }
    if (oldState.channelId) {
      const c = Object.values(clans).find(x => x.guildId === oldState.guild.id && (x.tempVoiceIds || []).includes(oldState.channelId));
      if (c && oldState.channel && oldState.channel.members.size === 0) {
        await oldState.channel.delete("Üres ideiglenes klán voice szoba").catch(() => null);
        c.tempVoiceIds = c.tempVoiceIds.filter(id => id !== oldState.channelId); saveData();
      }
    }
  } catch (e) { console.error("Ideiglenes voice szoba hiba:", e); }
});

client.login(TOKEN).catch(e => { console.error("Discord bejelentkezési hiba:", e); process.exit(1); });
