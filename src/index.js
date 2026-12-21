require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, UserSelectMenuBuilder
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(__dirname, "..", "data", "clans.json"));
if (!TOKEN || !GUILD_ID) { console.error("Hiányzó DISCORD_TOKEN vagy GUILD_ID."); process.exit(1); }

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers] });

async function recoverClanRegistryFromDiscord() {
  const guild = await client.guilds.fetch(GUILD_ID);
  const [fetchedRoles, fetchedChannels, fetchedMembers] = await Promise.all([
    guild.roles.fetch(),
    guild.channels.fetch(),
    guild.members.fetch()
  ]);
  const roles = [...fetchedRoles.values()].filter(Boolean);
  const channels = [...fetchedChannels.values()].filter(Boolean);
  const members = [...fetchedMembers.values()].filter(Boolean);
  const normalize = value => String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("hu-HU")
    .trim();
  const clanRoles = roles.filter(role => normalize(role.name).endsWith(" klan tag"));
  const categories = channels.filter(channel => channel.type === ChannelType.GuildCategory);
  let recovered = 0;
  let skipped = 0;
  const roleAudit = [];

  for (const role of clanRoles) {
    const name = role.name.replace(/^⬩\s*/, "").replace(/\s*(?:\|\s*)?klán tag$/i, "").trim();
    if (!name) {
      skipped++;
      roleAudit.push({ role: role.name, reason: "empty-clan-name" });
      continue;
    }

    const normalizedName = normalize(name);
    const category = categories.find(channel => {
      const categoryName = normalize(channel.name);
      return categoryName === normalize(name + " klán részleg") ||
        (categoryName.includes(normalizedName) && categoryName.includes("klan") && categoryName.includes("reszleg"));
    });
    if (!category) {
      skipped++;
      roleAudit.push({ role: role.name, clanName: name, reason: "category-not-found" });
      continue;
    }

    const children = channels.filter(channel => channel.parentId === category.id);
    const chat = children.find(channel =>
      channel.type === ChannelType.GuildText && normalize(channel.name).includes("klan-chat")
    ) || children.find(channel => channel.type === ChannelType.GuildText);
    const lobby = children.find(channel =>
      channel.type === ChannelType.GuildVoice && normalize(channel.name).includes("voice-szoba-letrehozo")
    ) || children.find(channel => channel.type === ChannelType.GuildVoice);

    const excludedIds = new Set([guild.id, role.id, client.user.id]);
    const visibleOverwrites = [...category.permissionOverwrites.cache.values()].filter(overwrite =>
      !excludedIds.has(overwrite.id) &&
      overwrite.allow.has(PermissionFlagsBits.ViewChannel)
    );
    const ownerOverwrite = visibleOverwrites.find(overwrite => overwrite.type === 1) || visibleOverwrites[0];
    const ownerId = ownerOverwrite?.id;
    if (!ownerId || !chat || !lobby) {
      skipped++;
      roleAudit.push({
        role: role.name,
        clanName: name,
        category: category.name,
        visibleMemberOverwrites: visibleOverwrites.length,
        textChannelFound: !!chat,
        voiceChannelFound: !!lobby,
        reason: !ownerId ? "owner-overwrite-not-found" : !chat ? "clan-chat-not-found" : "voice-lobby-not-found"
      });
      continue;
    }

    if (!clans[role.id]) {
      clans[role.id] = {
        guildId: guild.id,
        name,
        roleId: role.id,
        categoryId: category.id,
        channelId: chat.id,
        lobbyVoiceId: lobby.id,
        tempVoiceIds: children
          .filter(channel => channel.type === ChannelType.GuildVoice && channel.id !== lobby.id)
          .map(channel => channel.id),
        ownerId,
        memberIds: [...role.members.keys()].filter(id => id !== ownerId),
        createdAt: role.createdAt?.toISOString() || new Date().toISOString()
      };
      recovered++;
    }
    roleAudit.push({ role: role.name, clanName: name, category: category.name, result: clans[role.id] ? "registered" : "not-registered" });
  }

  if (recovered > 0) saveData();
  const registered = Object.values(clans).filter(clan => clan.guildId === guild.id).length;
  console.log("Clan registry recovery audit:", JSON.stringify({
    registered,
    recovered,
    roleCount: roles.length,
    clanRolesFound: clanRoles.length,
    categoriesFound: categories.length,
    guildMembersFetched: members.length,
    skipped,
    roleAudit
  }));
}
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
    .setDescription("A panelt minden szervertag megnyithatja. Klánt létrehozni és a saját klán adatait megtekinteni bárki jogosult tagként tudja; meghívás, kirúgás és feloszlatás csak a klánvezetőnek érhető el.")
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

async function createClan(guild, user, name, color = "#D4AF37") {
  if (name.length < 2 || name.length > 24) throw new Error("A klán neve 2 és 24 karakter közötti legyen.");
  if (memberClan(guild.id, user.id)) throw new Error("Már tagja vagy egy klánnak.");
  if (Object.values(clans).some(c => c.guildId === guild.id && slug(c.name) === slug(name))) throw new Error("Már létezik ilyen nevű klán.");
  let role, category, chat, lobby;
  try {
    role = await guild.roles.create({ name: name + " klán tag", color: Number.parseInt(color.slice(1), 16), mentionable: true, reason: "Klán létrehozása: " + name });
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


const WEB_BASE_URL = process.env.WEB_BASE_URL || "https://klan-bot-production-20a51dec.up.railway.app";
const usedColorTokens = new Set();
function makeColorToken(payload) {
  const data = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 10 * 60 * 1000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN).update(data).digest("base64url");
  return data + "." + sig;
}
function readColorToken(token) {
  if (typeof token !== "string" || usedColorTokens.has(token)) throw new Error("Ez a színválasztó link már lejárt vagy felhasználták.");
  const parts = token.split(".");
  if (parts.length !== 2) throw new Error("Érvénytelen színválasztó link.");
  const expected = crypto.createHmac("sha256", TOKEN).update(parts[0]).digest();
  let actual;
  try { actual = Buffer.from(parts[1], "base64url"); } catch { throw new Error("Érvénytelen színválasztó link."); }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error("Érvénytelen színválasztó link.");
  const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  if (!payload.exp || payload.exp < Date.now()) throw new Error("A színválasztó link lejárt. Indítsd újra a klán létrehozását.");
  return payload;
}
function colorPickerPage(token) {
  const safeToken = JSON.stringify(token);
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Klán rang színválasztó</title>
  <style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at top,#252b3b,#10131b 65%);color:#fff;font:16px system-ui;display:grid;place-items:center;padding:20px}.card{width:min(100%,440px);background:#1b2030;border:1px solid #394158;border-radius:22px;padding:24px;box-shadow:0 20px 70px #0008;text-align:center}h1{font-size:23px;margin:0 0 8px}p{color:#b8c0d4;margin:0 0 18px}.wheel-wrap{display:grid;place-items:center;margin:10px auto 16px}canvas{width:min(78vw,320px);height:min(78vw,320px);touch-action:none;cursor:crosshair}.preview{height:48px;border-radius:12px;border:1px solid #ffffff44;margin:12px 0}.hex{font:600 18px ui-monospace;background:#111522;border:1px solid #424b63;border-radius:10px;padding:10px;width:150px;color:white;text-align:center}.row{display:flex;align-items:center;justify-content:center;gap:12px;margin:12px 0}.btn{border:0;border-radius:12px;background:#d4af37;color:#171717;font-weight:800;padding:14px 20px;width:100%;font-size:16px;cursor:pointer}.btn:disabled{opacity:.5}.hint{font-size:12px;color:#929db5;margin-top:12px}</style></head><body><main class="card"><h1>🎨 Rang színének kiválasztása</h1><p>Válassz egy színt a kör alakú RGB színkeréken!</p><div class="wheel-wrap"><canvas id="wheel" width="320" height="320"></canvas></div><div class="row"><span>Világosság</span><input id="light" type="range" min="25" max="100" value="85"></div><div id="preview" class="preview"></div><div class="row"><label for="hex">HEX</label><input id="hex" class="hex" value="#D4AF37" maxlength="7"></div><button id="save" class="btn">Rang létrehozása ezzel a színnel</button><div class="hint">A link 10 percig használható, és csak egyszer küldhető be.</div><div id="status" class="hint"></div></main>
  <script>
  const token=${safeToken},c=document.getElementById('wheel'),ctx=c.getContext('2d'),hex=document.getElementById('hex'),light=document.getElementById('light'),preview=document.getElementById('preview'),save=document.getElementById('save'),status=document.getElementById('status');let hue=45;
  function color(){return '#'+[hue,100,Number(light.value)].map((v,i)=>{if(i===0)return v;return v}).join(',')}
  function hsvToHex(h,s,v){s/=100;v/=100;let f=(n,k=(n+h/60)%6)=>v-v*s*Math.max(Math.min(k,4-k,1),0);return '#'+[f(5),f(3),f(1)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('').toUpperCase()}
  function draw(){ctx.clearRect(0,0,320,320);for(let a=0;a<360;a++){ctx.beginPath();ctx.strokeStyle='hsl('+a+',100%,50%)';ctx.lineWidth=28;ctx.arc(160,160,132,(a-90)*Math.PI/180,(a+1-90)*Math.PI/180);ctx.stroke()}ctx.beginPath();ctx.arc(160,160,111,0,Math.PI*2);ctx.fillStyle='#252b3b';ctx.fill();ctx.beginPath();ctx.arc(160,160,132,0,Math.PI*2);ctx.strokeStyle='#ffffff33';ctx.lineWidth=1;ctx.stroke();const a=(hue-90)*Math.PI/180;ctx.beginPath();ctx.arc(160+132*Math.cos(a),160+132*Math.sin(a),9,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=3;ctx.stroke();let col=hsvToHex(hue,100,light.value);hex.value=col;preview.style.background=col}
  function pick(e){const r=c.getBoundingClientRect(),x=(e.clientX-r.left)*320/r.width-160,y=(e.clientY-r.top)*320/r.height-160;if(Math.hypot(x,y)<170&&Math.hypot(x,y)>92){hue=(Math.atan2(y,x)*180/Math.PI+90+360)%360;draw()}}
  c.addEventListener('pointerdown',e=>{c.setPointerCapture(e.pointerId);pick(e)});c.addEventListener('pointermove',e=>{if(e.buttons)pick(e)});light.addEventListener('input',draw);hex.addEventListener('input',()=>{if(/^#[0-9a-fA-F]{6}$/.test(hex.value))preview.style.background=hex.value});hex.addEventListener('change',()=>{if(/^#[0-9a-fA-F]{6}$/.test(hex.value)){let n=parseInt(hex.value.slice(1),16),r=n>>16,g=n>>8&255,b=n&255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;hue=d===0?0:max===r?60*((g-b)/d%6):max===g?60*((b-r)/d+2):60*((r-g)/d+4);hue=(hue+360)%360;light.value=Math.round(max/255*100);draw()}});draw();
  save.addEventListener('click',async()=>{if(!/^#[0-9a-fA-F]{6}$/.test(hex.value)){status.textContent='Adj meg érvényes HEX színt.';return}save.disabled=true;status.textContent='Klán és rang létrehozása...';try{const r=await fetch('/api/clan-color',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,color:hex.value.toUpperCase()})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Hiba történt');document.querySelector('.card').innerHTML='<h1>✅ Klán létrehozva!</h1><p>A klánrang a kiválasztott színt kapta.</p><div class="preview" style="background:'+d.color+'"></div><p>'+d.message+'</p>'; }catch(e){status.textContent=e.message;save.disabled=false}});
  </script></body></html>`;
}
function sendColorPicker(i, name) {
  const token = makeColorToken({ guildId: i.guildId, userId: i.user.id, name });
  const url = WEB_BASE_URL + "/color?token=" + encodeURIComponent(token);
  return i.reply({ content: "🎨 **Válaszd ki a klánrang színét!**\nA gomb megnyitja a kör alakú RGB színválasztót. A link 10 percig érvényes.", components: [
    new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("RGB színválasztó megnyitása").setStyle(ButtonStyle.Link).setURL(url))
  ], ephemeral: true });
}
const webServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/color") {
    const token = url.searchParams.get("token") || "";
    try { readColorToken(token); res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); res.end(colorPickerPage(token)); }
    catch (e) { res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }); res.end(e.message); }
    return;
  }
  if (req.method === "POST" && url.pathname === "/api/clan-color") {
    let raw = ""; req.on("data", chunk => { raw += chunk; if (raw.length > 4096) req.destroy(); });
    req.on("end", async () => {
      try {
        const body = JSON.parse(raw || "{}"), payload = readColorToken(body.token);
        if (!/^#[0-9A-Fa-f]{6}$/.test(body.color || "")) throw new Error("Érvénytelen színkód.");
        const guild = await client.guilds.fetch(payload.guildId);
        const user = await client.users.fetch(payload.userId);
        usedColorTokens.add(body.token);
        const made = await createClan(guild, user, payload.name, body.color.toUpperCase());
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ color: body.color.toUpperCase(), message: payload.name + " klán elkészült. Visszatérhetsz a Discordra." }));
        console.log("Klán létrehozva színválasztóval:", payload.name, body.color);
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ error: e.message || "Nem sikerült létrehozni a klánt." }));
      }
    });
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Not found");
});
webServer.listen(3000, "0.0.0.0", () => console.log("RGB színválasztó web szerver elindult."));

async function ensureClanRolesMentionable() {
  const guild = await client.guilds.fetch(GUILD_ID);
  for (const clan of Object.values(clans).filter(c => c.guildId === GUILD_ID)) {
    const role = await guild.roles.fetch(clan.roleId).catch(() => null);
    if (role && !role.mentionable) {
      await role.setMentionable(true, "A klánrangot minden szervertag megjelölheti").catch(error =>
        console.error("Nem sikerült engedélyezni a klánrang megjelölését:", clan.name, error.message)
      );
    }
  }
}

client.once("ready", async () => {
  console.log("Bejelentkezve: " + client.user.tag);
  console.log("Klán Bot elindult.");
  await recoverClanRegistryFromDiscord().catch(error => console.error("Klánadatok visszaállítása Discordból:", error));
  await ensureClanRolesMentionable().catch(error => console.error("Klánrangok szinkronizálása:", error));
});

client.on("messageCreate", async message => {
  try {
    if (!message.guild || message.author.bot || message.guild.id !== GUILD_ID) return;
    const command = message.content.trim();
    if (!/^!tagok(?:\s|$)/i.test(command)) return;

    // Klántag a saját klánját kérheti le paraméter nélkül.
    // Más szervertag a kívánt klánrang megjelölésével kérheti le: !tagok @Klánrang.
    const mentionMatch = command.match(/^!tagok\s+(?:<@&(\d{17,20})>|(\d{17,20}))\s*$/i);
    const requestedRoleId = message.mentions.roles.first()?.id || mentionMatch?.[1] || mentionMatch?.[2];
    let clan;

    if (requestedRoleId) {
      clan = clans[requestedRoleId];
      if (!clan || clan.guildId !== message.guild.id) {
        return message.reply("❌ Ez a rang nem tartozik egy aktív klánhoz sem ezen a szerveren.");
      }
    } else {
      clan = memberClan(message.guild.id, message.author.id);
      if (!clan) {
        const available = Object.values(clans).filter(c => c.guildId === message.guild.id);
        if (available.length === 1) clan = available[0];
        else {
          const choices = available.length
            ? available.map(c => "• **" + c.name + "** — <@&" + c.roleId + ">").join("\n")
            : "Jelenleg nincs létrehozott klán.";
          return message.reply({ content: "ℹ️ Bárki használhatja ezt a parancsot. A listázni kívánt klán megjelölése: !tagok @Klánrang.\n\n**Elérhető klánok:**\n" + choices, allowedMentions: { parse: [] } });
        }
      }
    }

    const role = await message.guild.roles.fetch(clan.roleId).catch(() => null);
    if (!role) return message.reply("❌ A klánrang nem található.");
    if (!role.mentionable) {
      await role.setMentionable(true, "A klánrang nyilvános megjelölésének engedélyezése");
    }

    // Friss taglista lekérése, hogy minden jelenlegi rangviselő megjelenjen.
    await message.guild.members.fetch();
    const members = [...role.members.values()]
      .filter(member => !member.user.bot)
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "hu"));

    const header = "📢 **Klántagok – " + clan.name + "**\n" +
      "🔔 " + role.toString() + "\n" +
      "👥 **Tagok száma: " + members.length + "**";
    const lines = members.length
      ? members.map((member, index) => (index + 1) + ". <@" + member.id + ">")
      : ["Jelenleg nincs tag ezen a rangon."];

    // Discord üzenethossz-korlát miatt szükség esetén több nyilvános üzenetre bontjuk.
    const chunks = [];
    let current = header;
    for (const line of lines) {
      if ((current + "\n" + line).length > 1900) {
        chunks.push(current);
        current = line;
      } else {
        current += "\n" + line;
      }
    }
    chunks.push(current);

    for (let index = 0; index < chunks.length; index++) {
      await message.channel.send({
        content: chunks[index],
        allowedMentions: { roles: index === 0 ? [role.id] : [], parse: [] }
      });
    }
  } catch (error) {
    console.error("!tagok parancs hiba:", error);
    await message.reply("❌ Nem sikerült lekérni a klántagokat. Ellenőrizd a bot jogosultságait és az engedélyezett Discord Intents beállításokat.").catch(() => null);
  }
});

client.on("interactionCreate", async i => {
  if (i.guildId !== GUILD_ID) return;
  const guild = i.guild;
  try {
    if (i.isChatInputCommand()) {
      if (i.commandName === "parancsok") {
        const help = new EmbedBuilder().setColor(0xD4AF37)
          .setTitle("📖 ROB RUN HUNGARY | Klán Bot – Parancsok")
          .setDescription("Itt találod a klánkezelő bot használható parancsait.")
          .addFields(
            { name: "🛡️ Klánkezelés", value: "`/klan-panel` – Megnyitja a nyilvános klánkezelő panelt.\n`/klan-letrehozas nev:` – Új klánt hoz létre, és megnyitja a színválasztót.\n`/klan-info` – Megmutatja a saját klánod adatait." },
            { name: "👥 Tagkezelés", value: "`/klan-meghivo tag:` – Meghív egy tagot a saját klánodba.\n`/klan-kirugas tag:` – Eltávolít egy tagot a saját klánodból.\n`!tagok @Klánrang` – Nyilvánosan kilistázza a megjelölt klán tagjait." },
            { name: "⚙️ Vezetői és admin parancsok", value: "`/klan-feloszlatas megerosites:` – Megerősítés után feloszlatja a saját klánodat.\n`/klan-lista` – Adminisztrátoroknak kilistázza a szerver klánjait." },
            { name: "🔐 Jogosultságok", value: "A panelt bárki megnyithatja, és a `!tagok` parancs is minden szervertagnak elérhető. Meghívni, kirúgni és feloszlatni csak a saját klán vezetője tud." }
          ).setFooter({ text: "Rob Run Hungary • Klán Bot" });
        return i.reply({ embeds: [help], ephemeral: true });
      }
      if (i.commandName === "klan-panel") return i.reply({ ...panel(), ephemeral: false });
      if (i.commandName === "klan-letrehozas") {
        const name = i.options.getString("nev", true).trim();
        if (memberClan(guild.id, i.user.id)) return fail(i, "Már tagja vagy egy klánnak.");
        return sendColorPicker(i, name);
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
      const name = i.fields.getTextInputValue("name").trim();
      if (memberClan(guild.id, i.user.id)) return fail(i, "Már tagja vagy egy klánnak.");
      return sendColorPicker(i, name);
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
