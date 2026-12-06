require("dotenv").config();

const { REST, Routes } = require("discord.js");
const commands = require("./commands");

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID || "1579115692437803121";
const GUILD_ID = process.env.GUILD_ID;

const missing = [];
if (!DISCORD_TOKEN) missing.push("DISCORD_TOKEN");
if (!GUILD_ID) missing.push("GUILD_ID");

if (missing.length) {
  console.error("Hiányzó Render Environment változó(k): " + missing.join(", "));
  process.exit(1);
}

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

(async () => {
  try {
    console.log("Slash parancsok regisztrálása...");
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );
    console.log("A slash parancsok sikeresen regisztrálva lettek.");
  } catch (error) {
    console.error("Parancsregisztrációs hiba:", error);
    process.exitCode = 1;
  }
})();
