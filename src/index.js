require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const {
  Client,
  GatewayIntentBits,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const CATEGORY_ID = process.env.CLAN_CATEGORY_ID || null;
const DATA_FILE = path.resolve(
  process.env.DATA_FILE || path.join(__dirname, "..", "data", "clans.json")
);

if (!TOKEN || !GUILD_ID) {
  console.error("Hiányzó .env beállítás: DISCORD_TOKEN vagy GUILD_ID.");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

function loadData() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, "{}\n", "utf8");
    }
    const value = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (error) {
    console.error("Nem olvasható a clans.json:", error);
    process.exit(1);
  }
}

let clans = loadData();

function saveData() {
  const tempFile = DATA_FILE + ".tmp";
  fs.writeFileSync(tempFile, JSON.stringify(clans, null, 2), "utf8");
  fs.renameSync(tempFile, DATA_FILE);
}

function cleanName(value) {
  return value.trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .toLowerCase()
    .slice(0, 24) || "klan";
}

function getClanByOwner(guildId, userId) {
  return Object.values(clans).find(clan =>
    clan.guildId === guildId && clan.ownerId === userId
  );
}

function getClanForMember(guildId, userId) {
  return Object.values(clans).find(clan =>
    clan.guildId === guildId &&
    (clan.ownerId === userId || clan.memberIds.includes(userId))
  );
}

function isManager(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false;
}

async function replyError(interaction, message) {
  const payload = { content: "❌ " + message, ephemeral: true };
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp(payload);
  }
  return interaction.reply(payload);
}

client.once("ready", () => {
  console.log("Bejelentkezve: " + client.user.tag);
  console.log("Klán Bot elindult.");
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.guildId !== GUILD_ID) {
    return replyError(interaction, "Ez a bot nincs ehhez a szerverhez konfigurálva.");
  }

  const guild = interaction.guild;

  try {
    if (interaction.commandName === "klan-letrehozas") {
      const rawName = interaction.options.getString("nev", true).trim();
      const channelSlug = cleanName(rawName);

      if (rawName.length < 2 || rawName.length > 24) {
        return replyError(interaction, "A klán neve 2 és 24 karakter közötti legyen.");
      }

      if (getClanForMember(guild.id, interaction.user.id)) {
        return replyError(interaction, "Már tagja vagy egy klánnak. Előbb lépj ki vagy oszlasd fel a jelenlegi klánodat.");
      }

      const duplicate = Object.values(clans).some(clan =>
        clan.guildId === guild.id && cleanName(clan.name) === channelSlug
      );
      if (duplicate) {
        return replyError(interaction, "Már létezik ilyen nevű klán.");
      }

      await interaction.deferReply({ ephemeral: true });

      let role = null;
      let channel = null;

      try {
        role = await guild.roles.create({
          name: "⚔ " + rawName,
          color: 0xD4AF37,
          reason: "Klán létrehozása: " + rawName
        });

        const permissionOverwrites = [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
          },
          {
            id: role.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks
            ]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          }
        ];

        channel = await guild.channels.create({
          name: ("klan-" + channelSlug).slice(0, 90),
          type: ChannelType.GuildText,
          topic: rawName + " klán privát csevegője. Klánvezető: " + interaction.user.tag,
          parent: CATEGORY_ID || undefined,
          permissionOverwrites,
          reason: "Klánszoba létrehozása: " + rawName
        });

        const owner = await guild.members.fetch(interaction.user.id);
        await owner.roles.add(role);

        clans[role.id] = {
          guildId: guild.id,
          name: rawName,
          roleId: role.id,
          channelId: channel.id,
          ownerId: interaction.user.id,
          memberIds: [],
          createdAt: new Date().toISOString()
        };
        saveData();
      } catch (error) {
        if (channel) {
          await channel.delete("Klán létrehozásának visszavonása").catch(() => null);
        }
        if (role) {
          await role.delete("Klán létrehozásának visszavonása").catch(() => null);
        }
        throw error;
      }

      const embed = new EmbedBuilder()
        .setColor(0xD4AF37)
        .setTitle("⚔ Klán létrehozva!")
        .setDescription("Sikeresen létrehoztad a **" + rawName + "** klánt.")
        .addFields(
          { name: "Klán rang", value: "<@&" + role.id + ">", inline: true },
          { name: "Klán csevegő", value: "<#" + channel.id + ">", inline: true },
          { name: "Klánvezető", value: "<@" + interaction.user.id + ">", inline: true }
        )
        .setFooter({ text: "Használd a /klan-meghivo parancsot új tagok felvételéhez." });

      return interaction.editReply({ embeds: [embed] });
    }

    if (interaction.commandName === "klan-meghivo") {
      const clan = getClanByOwner(guild.id, interaction.user.id);
      if (!clan) {
        return replyError(interaction, "Csak a saját klánod vezetőjeként hívhatsz meg tagokat.");
      }

      const target = interaction.options.getUser("tag", true);
      if (target.bot) return replyError(interaction, "Botot nem lehet klántagként meghívni.");
      if (target.id === clan.ownerId) return replyError(interaction, "A klánvezető már tagja a saját klánjának.");
      if (clan.memberIds.includes(target.id)) return replyError(interaction, "Ez a felhasználó már tagja a klánnak.");
      if (getClanForMember(guild.id, target.id)) {
        return replyError(interaction, "Ez a felhasználó már egy másik klán tagja.");
      }

      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) {
        return replyError(interaction, "A meghívni kívánt felhasználó nincs ezen a Discord-szerveren.");
      }

      const role = await guild.roles.fetch(clan.roleId).catch(() => null);
      const channel = await guild.channels.fetch(clan.channelId).catch(() => null);
      if (!role || !channel) {
        return replyError(interaction, "A klán rangja vagy csevegőszobája nem található. Kérj segítséget egy adminisztrátortól.");
      }

      await member.roles.add(role, "Meghívás a(z) " + clan.name + " klánba");
      clan.memberIds.push(target.id);
      saveData();

      await channel.send({
        content: "⚔ Üdv a klánban, <@" + target.id + ">! Meghívott: <@" + interaction.user.id + ">.",
        allowedMentions: { users: [target.id, interaction.user.id] }
      }).catch(() => null);

      return interaction.reply({
        content: "✅ <@" + target.id + "> megkapta a **" + clan.name + "** klán rangját, és hozzáfér a klán csevegőhöz.",
        ephemeral: true
      });
    }

    if (interaction.commandName === "klan-kirugas") {
      const clan = getClanByOwner(guild.id, interaction.user.id);
      if (!clan) {
        return replyError(interaction, "Ezt a parancsot csak a saját klánod vezetőjeként használhatod.");
      }

      const target = interaction.options.getUser("tag", true);
      if (target.id === clan.ownerId) {
        return replyError(interaction, "A klánvezetőt nem lehet kirúgni. A klán feloszlatásához használd a /klan-feloszlatas parancsot.");
      }
      if (!clan.memberIds.includes(target.id)) {
        return replyError(interaction, "Ez a felhasználó nem tagja a klánodnak.");
      }

      const role = await guild.roles.fetch(clan.roleId).catch(() => null);
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (member && role) {
        await member.roles.remove(role, "Eltávolítás a(z) " + clan.name + " klánból");
      }

      clan.memberIds = clan.memberIds.filter(id => id !== target.id);
      saveData();

      const channel = await guild.channels.fetch(clan.channelId).catch(() => null);
      if (channel) {
        await channel.send("🚪 <@" + target.id + "> eltávolításra került a klánból.").catch(() => null);
      }

      return interaction.reply({
        content: "✅ <@" + target.id + "> eltávolítva a **" + clan.name + "** klánból.",
        ephemeral: true
      });
    }

    if (interaction.commandName === "klan-feloszlatas") {
      const clan = getClanByOwner(guild.id, interaction.user.id);
      if (!clan) {
        return replyError(interaction, "A klánt csak a saját klánod vezetőjeként oszlathatod fel.");
      }

      const confirmed = interaction.options.getBoolean("megerosites", true);
      if (!confirmed) {
        return replyError(interaction, "A feloszlatás megszakítva. Ha biztos vagy benne, futtasd újra a parancsot megerosites: Igen értékkel.");
      }

      await interaction.deferReply({ ephemeral: true });
      const channel = await guild.channels.fetch(clan.channelId).catch(() => null);
      const role = await guild.roles.fetch(clan.roleId).catch(() => null);

      if (channel) {
        await channel.delete("A(z) " + clan.name + " klán feloszlatása").catch(() => null);
      }
      if (role) {
        await role.delete("A(z) " + clan.name + " klán feloszlatása").catch(() => null);
      }

      delete clans[clan.roleId];
      saveData();

      return interaction.editReply(
        "🗑️ A **" + clan.name + "** klán feloszlott. A klán rangja és csevegőszobája törölve lett."
      );
    }

    if (interaction.commandName === "klan-info") {
      const clan = getClanForMember(guild.id, interaction.user.id);
      if (!clan) return replyError(interaction, "Nem vagy egy klán tagja sem.");

      const memberMentions = clan.memberIds.length
        ? clan.memberIds.map(id => "<@" + id + ">").join("\n")
        : "Még nincs felvett tag.";

      const embed = new EmbedBuilder()
        .setColor(0xD4AF37)
        .setTitle("⚔ " + clan.name)
        .addFields(
          { name: "Klánvezető", value: "<@" + clan.ownerId + ">", inline: true },
          { name: "Klán rang", value: "<@&" + clan.roleId + ">", inline: true },
          { name: "Csevegő", value: "<#" + clan.channelId + ">", inline: true },
          { name: "Tagok (" + clan.memberIds.length + ")", value: memberMentions }
        );

      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.commandName === "klan-lista") {
      if (!isManager(interaction)) {
        return replyError(interaction, "Ehhez szerveradmin jogosultság szükséges.");
      }

      const list = Object.values(clans).filter(clan => clan.guildId === guild.id);
      if (!list.length) {
        return interaction.reply({ content: "Jelenleg nincs létrehozott klán.", ephemeral: true });
      }

      const lines = list.map(clan =>
        "• **" + clan.name + "** — vezető: <@" + clan.ownerId + "> — <#" + clan.channelId + ">"
      );
      return interaction.reply({ content: lines.join("\n"), ephemeral: true });
    }
  } catch (error) {
    console.error("Hiba a /" + interaction.commandName + " parancsnál:", error);
    const message = "Hiba történt a parancs végrehajtásakor. Ellenőrizd a bot jogosultságait és a naplót.";
    return replyError(interaction, message).catch(() => null);
  }
});

client.login(TOKEN).catch(error => {\n  console.error("Discord bejelentkezési hiba:", error);\n  process.exit(1);\n});
