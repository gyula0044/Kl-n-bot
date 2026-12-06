require("dotenv").config();

const { REST, Routes } = require("discord.js");
const commands = require("./commands");

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;

if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error("Hiányzó .env beállítás: DISCORD_TOKEN, CLIENT_ID vagy GUILD_ID.");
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
