const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const commands = [
  new SlashCommandBuilder().setName("parancsok").setDescription("Kil istázza a bot parancsait és azok használatát."),
  new SlashCommandBuilder().setName("klan-panel").setDescription("Megjeleníti a klánkezelő panelt.").setDefaultMemberPermissions(null),
  new SlashCommandBuilder().setName("klan-letrehozas").setDescription("Új klánt hoz létre saját ranggal, kategóriával és hangszobákkal.").addStringOption(o => o.setName("nev").setDescription("A klán neve (2–24 karakter)").setMinLength(2).setMaxLength(24).setRequired(true)),
  new SlashCommandBuilder().setName("klan-meghivo").setDescription("Meghív egy Discord-tagot a saját klánodba.").addUserOption(o => o.setName("tag").setDescription("A meghívni kívánt Discord-tag").setRequired(true)),
  new SlashCommandBuilder().setName("klan-kirugas").setDescription("Eltávolít egy tagot a saját klánodból.").addUserOption(o => o.setName("tag").setDescription("Az eltávolítandó Discord-tag").setRequired(true)),
  new SlashCommandBuilder().setName("klan-feloszlatas").setDescription("Feloszlatja a klánt és törli a hozzá tartozó csatornákat.").addBooleanOption(o => o.setName("megerosites").setDescription("Igen esetén véglegesen feloszlatja.").setRequired(true)),
  new SlashCommandBuilder().setName("klan-info").setDescription("Megmutatja a saját klánod adatait."),
  new SlashCommandBuilder().setName("klan-lista").setDescription("Felsorolja a szerveren működő klánokat.").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];
module.exports = commands.map(command => command.toJSON());