const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("klan-letrehozas")
    .setDescription("Új klánt hoz létre saját ranggal és privát csevegőszobával.")
    .addStringOption(option =>
      option.setName("nev")
        .setDescription("A klán neve (2–24 karakter)")
        .setMinLength(2)
        .setMaxLength(24)
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("klan-meghivo")
    .setDescription("Meghív egy Discord-tagot a saját klánodba.")
    .addUserOption(option =>
      option.setName("tag")
        .setDescription("A meghívni kívánt Discord-tag")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("klan-kirugas")
    .setDescription("Eltávolít egy tagot a saját klánodból.")
    .addUserOption(option =>
      option.setName("tag")
        .setDescription("Az eltávolítandó Discord-tag")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("klan-feloszlatas")
    .setDescription("Feloszlatja a klánt, és törli a klán rangját és szobáját.")
    .addBooleanOption(option =>
      option.setName("megerosites")
        .setDescription("Igen esetén véglegesen feloszlatja a klánt.")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("klan-info")
    .setDescription("Megmutatja a saját klánod adatait és tagjait."),
  new SlashCommandBuilder()
    .setName("klan-lista")
    .setDescription("Felsorolja a szerveren működő klánokat.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];

module.exports = commands.map(command => command.toJSON());
