# Klán Bot

Magyar nyelvű ROB RUN Discord klánkezelő bot Discord.js v14 alapon. A bot a Discord-szerveren hoz létre klánokat, rangokat és privát csevegőszobákat.

## Funkciók és parancsok

| Parancs | Funkció |
|---|---|
| `/klan-letrehozas nev:` | Új klánrangot és privát klánszobát hoz létre; a létrehozó lesz a vezető |
| `/klan-meghivo tag:` | Meghív egy tagot, kiosztja neki a klánrangot és hozzáférést ad a szobához |
| `/klan-kirugas tag:` | Eltávolít egy tagot, leveszi róla a klánrangot |
| `/klan-feloszlatas megerosites:` | Megerősítés után törli a klán rangját, szobáját és nyilvántartását |
| `/klan-info` | Megmutatja a saját klán adatait és tagjait |
| `/klan-lista` | Adminisztrátori jogosultsággal kilistázza a szerver klánjait |
| `/parancsok` | Súgót ad a bot parancsairól és jogosultságairól |
| `!tagok [@klánrang]` | Bárki lekérheti a megjelölt klán taglistáját; klántagként paraméter nélkül a saját klánod listáját kapod |

Egy felhasználó egyszerre egy klánhoz tartozhat. Meghívni, kirúgni és feloszlatni a klánt csak az adott klán vezetője tudja. A !tagok parancs minden szervertag számára elérhető; a klánrangok mindenki által megjelölhetők. A klánszobát csak a klán rangjával rendelkező tagok és a vezető látják.

## Render telepítés

A Discord bot folyamatosan futó kapcsolatot tart fenn, ezért Renderen Background Worker szolgáltatásként hozd létre.

1. Render Dashboard → New → Background Worker.
2. Csatlakoztasd a GitHubot, majd válaszd ki ezt a külön repositoryt.
3. Root Directory: hagyd üresen (a projekt a repository gyökerében van).
4. Runtime: Node.
5. Build Command: `npm install`.
6. Start Command: `npm start` (a parancsok regisztrálása automatikusan megtörténik induláskor).
7. A Render Environment részén állítsd be:
   - `DISCORD_TOKEN` – a bot tokenje (titkos; soha ne töltsd fel GitHubra)
   - A `CLIENT_ID` beállítása nem szükséges; a bot Application ID-je a kódban szerepel.
   - `GUILD_ID` – a Discord-szerver azonosítója
   - `CLAN_CATEGORY_ID` – opcionális kategória ID
   - `DATA_FILE` – `/var/data/clans.json`, ha Persistent Disket csatolsz

A Start Command induláskor regisztrálja a slash parancsokat, majd elindítja a botot.

## Klánadatok tartós tárolása

A klánok adatai a Railway Volume-on tárolódnak a `/data/clans.json` fájlban. Renderen az alapértelmezett fájlrendszer nem tartós, ezért a szerver újraindítása vagy újratelepítése után az adatok elveszhetnek. A megőrzéshez csatolj Persistent Disket a Background Workerhez:

- Railway Volume mount: `/data`
- Environment variable: `DATA_FILE=/data/clans.json`

A Persistent Disk elérhetősége és díja a Render aktuális csomagjától függ; a szolgáltatás létrehozásakor ellenőrizd a Dashboardon.

## Discord bot jogosultságai

Az OAuth2 URL Generatorben válaszd a `bot` és `applications.commands` scope-okat. Szükséges botjogosultságok: Manage Roles, Manage Channels, View Channels, Send Messages, Read Message History, Embed Links. A bot saját rangját húzd a klánrangok fölé. Administrator jogosultság nem szükséges.

## Lokális futtatás

Node.js 20 vagy újabb verzióval:

```bash
npm install
cp .env.example .env
npm run register
npm start
```

A `.env` fájlban töltsd ki a Discord token, Application ID és szerver ID értékeket.

## Biztonság és korlátok

- A valódi `DISCORD_TOKEN` kizárólag Render Environment változóként vagy helyi, nem verziókezelt `.env` fájlban szerepeljen.
- Ez a bot Discordon kezel klánokat; nem hoz létre klánt a ROB RUN játékon belül.
