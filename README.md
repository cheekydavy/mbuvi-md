<div align="center">

# 🤖 Mbuvi MD

**A fast, reliable WhatsApp bot. One app, one bot, one session.**

[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![WhatsApp](https://img.shields.io/badge/WhatsApp-Multi--Device-25D366?logo=whatsapp&logoColor=white)](https://github.com/cheekydavy/mbuvi-md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[**⭐ Star**](https://github.com/cheekydavy/mbuvi-md) · [**🍴 Fork**](https://github.com/cheekydavy/mbuvi-md/fork) · [**Get a session ID**](https://mbuvisessions.kensync.co.ke) · [**Deploy on Heroku**](https://dashboard.heroku.com/new?template=https://github.com/cheekydavy/mbuvi-md) · [**Commands**](#-commands) · [**Hosting guides**](#-hosting-guides)

</div>

---

## Contents

- [What is Mbuvi MD?](#-what-is-mbuvi-md)
- [Features](#-features)
- [Commands](#-commands)
- [Settings you can change from WhatsApp](#-settings-you-can-change-from-whatsapp)
- [Before you deploy](#-before-you-deploy)
- [Hosting guides](#-hosting-guides) (Heroku, Render, Koyeb, Railway, Fly.io, VPS, Docker)
- [Environment variables](#-environment-variables)
- [Run it on your computer](#-run-it-on-your-computer)
- [Updating](#-updating)
- [Troubleshooting](#-troubleshooting)
- [How it works](#-how-it-works)
- [Security](#-security)
- [Contact](#-contact) · [Disclaimer](#-disclaimer) · [License](#license)

---

## ✨ What is Mbuvi MD?

Mbuvi MD turns a WhatsApp account into a helpful assistant. Link it once, host it anywhere that runs Node.js, and your chats get downloaders, an AI assistant, sticker tools, group management and more, all through simple text commands like `.play`, `.sticker` or `.gpt`.

It is built on [Baileys](https://github.com/WhiskeySockets/Baileys) (the WhatsApp Web multi-device library) and designed around two ideas:

- **One app, one bot.** Every bot runs as its own small app with its own session, so one bot can never affect another and each can be restarted or updated on its own.
- **Fast.** Settings and session keys are held in memory, the database is only used to save them, commands run in parallel, and media is cached, so replies feel instant even on small hosts.

---

## 🚀 Features

**🎵 Downloaders**
- Songs and videos from YouTube (`.play`, `.video`) in several qualities, with cover art and song details embedded in the MP3
- Browse an artist's songs and pick one (`.artist`)
- TikTok video or audio, Instagram Reels and Facebook videos
- Repeated requests are served instantly from a short-lived cache

**🧠 AI**
- Ask questions and get answers from Google Gemini (`.gpt`)

**🛠️ Media tools**
- Turn photos, GIFs and short videos into stickers (`.sticker`) and stickers back into photos (`.toimg`)
- Upload any file and get a public link (`.url`)
- Save a view-once photo or video to your own chat (`.vv`)

**👥 Group management**
- Kick, add, promote and demote members
- Mute or open the group, rename it, change its description and icon
- Get or reset the invite link, tag everyone, export all members as a contacts file

**⚙️ Owner tools and automation**
- Change settings from WhatsApp itself: prefix, public or private mode, always online, auto view status, auto read, auto typing, anti call, anti-delete (off by default), and the `.alive` message (see [Settings](#-settings-you-can-change-from-whatsapp))
- Set the bot's name, about text and profile picture, block and unblock numbers

**🔒 Reliability**
- The WhatsApp session is stored in your database, so it **survives restarts and redeploys** on hosts that wipe their disk
- Automatic reconnection, and clear messages when WhatsApp logs the session out
- Short, readable logs (set `VERBOSE=1` to see everything)

---

## 📋 Commands

The default prefix is `.` (you can change it, see [Settings](#-settings-you-can-change-from-whatsapp)). Type `.menu` in WhatsApp to see the full list for your bot.

### Main
| Command | What it does |
|---|---|
| `.menu` | Shows all commands |
| `.help` | Shows the commands you can use |
| `.ping` | Replies with the bot's speed, uptime and memory in one message |
| `.alive` | Confirms the bot is online |
| `.system` | Shows host, uptime, speed, memory and Node version |
| `.uptime` | How long the bot has been running |
| `.repo` | Link to this repository |
| `.mbuvi` | Quick check that the bot is running |

### Media
| Command | What it does |
|---|---|
| `.play <song>` | Downloads a song from YouTube as MP3 |
| `.video <name>` | Downloads a YouTube video; you pick the quality |
| `.artist <name>` | Lists an artist's songs; pick one to get audio or video |
| `.tiktok <link>` | Downloads a TikTok video or its audio |
| `.ig <link>` | Downloads an Instagram Reel |
| `.fb <link>` | Downloads a Facebook video |
| `.sticker` | Photo, GIF or short video into a sticker (send with the caption, or reply) |
| `.toimg` | Reply to a sticker to get a photo |
| `.vv` | Reply to a view-once photo or video to receive it in your own chat |

### AI
| Command | What it does |
|---|---|
| `.gpt <question>` | Answers using Google Gemini (needs `GEMINI_API_KEY`) |

### Group (admins and the bot owner)
| Command | What it does |
|---|---|
| `.kick` | Removes a member (reply to their message, or `.kick 2547XXXXXXXX`) |
| `.add <number>` | Adds a member |
| `.promote` / `.demote` | Makes someone an admin / removes admin |
| `.mute` / `.unmute` | Only admins can send / everyone can send |
| `.groupname <name>` | Changes the group name |
| `.groupdesc <text>` | Changes the group description |
| `.groupicon` | Reply to an image to set it as the group icon |
| `.invitelink` | Shows the invite link |
| `.revoke` | Resets the invite link |
| `.tagall [message]` | Mentions everyone |

### Utility
| Command | What it does |
|---|---|
| `.url` | Uploads replied media and gives a public link |
| `.poll Question \| Option 1 \| Option 2` | Creates a native WhatsApp poll |
| `.vcard` | In a group: exports all members as a contacts file. In a chat: `.vcard <number> [name]` sends a contact card |
| `.location <lat> <long> [name]` | Sends a location pin |
| `.getpp [number]` | Fetches a profile picture |
| `.delete` | Reply to a bot message to delete it (the owner can delete any message) |

### Owner only
| Command | What it does |
|---|---|
| `.setvar [NAME value]` | Changes a bot setting (see below) |
| `.checkvars` | Shows all current settings |
| `.setowner [number]` | Sets the owner number, either directly or through a reply prompt |
| `.testowner` | Checks that you are recognised as the owner |
| `.setname <name>` | Changes the bot's display name |
| `.setstatus <text>` | Changes the bot's About text |
| `.setpp` | Reply to an image to set the bot's profile picture |
| `.fullpp` | Reply to an image to set the profile picture without cropping |
| `.block` / `.unblock` | Blocks or unblocks a number |

---

## ⚙️ Settings you can change from WhatsApp

Send `.setvar` to see everything, then `.setvar NAME` to choose with buttons or reply with a value when prompted. You can also use `.setvar NAME value` directly. Changes apply immediately and are saved in your database. `.checkvars` shows the current values. `.setowner` also accepts a reply with the new number and remains set after a restart.

| Setting | Values | What it does | Default |
|---|---|---|---|
| `PREFIX` | 1 to 3 characters | The character(s) every command starts with. Menus update automatically | `.` |
| `MODE` | `public` / `private` | `private` means only you can use the bot | `public` |
| `ALWAYS_ONLINE` | `on` / `off` | Keeps the account showing as online | `on` |
| `AUTO_VIEW_STATUS` | `on` / `off` | Views your contacts' statuses automatically | `on` |
| `AUTO_READ` | `on` / `off` | Marks incoming messages as read | `off` |
| `AUTO_TYPING` | `on` / `off` | Shows "typing..." while a command runs | `off` |
| `ANTI_CALL` | `on` / `off` | Rejects incoming calls automatically | `off` |
| `ANTI_DELETE` | `on` / `off` | Sends deleted incoming messages to the owner with sender and chat details | `off` |
| `ALIVE_MSG` | any text, or `default` | The text `.alive` shows | built-in |
| `ALIVE_IMG` | a link, `none`, or `default` | The picture `.alive` shows (`none` = text only) | built-in picture |

> **About anti-delete.** It is **off by default** because it forwards messages other people chose to delete. Turn it on only if you accept that, with `.setvar ANTI_DELETE on`, and only where the people you chat with would expect it. Bots that already saved this setting keep their saved value.

Examples:

```text
.setvar MODE private
.setvar AUTO_READ on
.setvar PREFIX !
.setvar ALIVE_MSG I am online and ready!
.setvar ALIVE_IMG none
```

---

## ✅ Before you deploy

Do these in order:

1. **⭐ Star this repository.** Press **Star** at the top right of the [GitHub page](https://github.com/cheekydavy/mbuvi-md). It helps other people find the project and keeps you updated.
2. **🍴 Fork this repository.** [Fork it here](https://github.com/cheekydavy/mbuvi-md/fork) to get your own copy. You deploy from your fork, and you update the bot later by syncing it.
3. **Get a session ID.** This links the bot to your WhatsApp account. Open **<https://mbuvisessions.kensync.co.ke>**, enter your number and link the device from WhatsApp (*Settings → Linked devices*). The bot sends you a long session ID in your WhatsApp chat. **Treat it like a password.**
4. **Get a Postgres database.** It stores your settings and keeps your WhatsApp session across restarts. Any Postgres works; these have free tiers:
   - **[Supabase](https://supabase.com)**: open your project, press **Connect**, choose **Session pooler** and copy the connection string. Replace `[YOUR-PASSWORD]` with your database password (URL-encode special characters).
   - **[Neon](https://neon.tech)**: create a project and copy the connection string.
   - Render, Railway and Heroku can also create a Postgres for you.
5. **A downloader API** *(optional)*. `.play`, `.video`, `.tiktok`, `.ig` and `.fb` call a separate downloader service, and you provide its address in `YTDL_API_URL`. Without it these commands tell you the downloader is not configured; everything else works.

> **Keep it always on.** WhatsApp bots need a host that stays running. Free plans that put your app to sleep (for example Render's free web service) will disconnect the bot whenever it sleeps.

Your bot also runs a tiny web server for hosts: `/` says it is running and `/health` returns `ok`, which hosts use as a health check.

---

## ☁️ Hosting guides

Every host needs the same three things: **Node.js 22**, the start command **`node index.js`**, and the [environment variables](#-environment-variables) (at minimum `SESSION_ID`, `OWNER_NUMBER`, `DATABASE_URL`). The bot listens on the `PORT` the host provides.

### Heroku

**One click:** [**Deploy to Heroku**](https://dashboard.heroku.com/new?template=https://github.com/cheekydavy/mbuvi-md), fill in the variables, press *Deploy app*, then under *Resources* make sure the `web` dyno is on (use the **Basic** dyno type so it never sleeps).

**From the terminal:**

```bash
git clone https://github.com/cheekydavy/mbuvi-md.git
cd mbuvi-md
cp .env.example .env        # fill in SESSION_ID, OWNER_NUMBER, DATABASE_URL ...
npm run deploy              # creates the app, sets the variables, deploys and shows the logs
```

`npm run deploy` needs the [Heroku CLI](https://devcenter.heroku.com/articles/heroku-cli) and `heroku login`. It reads your `.env`, creates the app (in a team if you set `DEPLOY_TEAM`), adds the buildpacks, sets the variables and pushes the code.

### Render

1. [Star](https://github.com/cheekydavy/mbuvi-md) and [fork](https://github.com/cheekydavy/mbuvi-md/fork) this repository, then on [render.com](https://render.com) choose **New → Web Service** and connect your fork.
2. **Runtime:** Node. **Build command:** `npm install`. **Start command:** `node index.js`.
3. Under **Environment**, add `SESSION_ID`, `OWNER_NUMBER`, `DATABASE_URL`, `NODE_VERSION` = `22` and any optional variables.
4. Choose a **paid instance** (Starter or higher). The free instance sleeps after inactivity, which disconnects the bot.
5. Deploy. Render sets `PORT` for you.

Alternatively choose **Docker** as the runtime and Render builds the included `Dockerfile`.

### Koyeb

1. [Star](https://github.com/cheekydavy/mbuvi-md) and [fork](https://github.com/cheekydavy/mbuvi-md/fork) this repository, then on [koyeb.com](https://www.koyeb.com) choose **Create Service → GitHub** and select your fork.
2. **Builder:** Buildpack (or Dockerfile). **Run command:** `node index.js`.
3. Add the environment variables as **secrets or variables**.
4. **Exposed port:** use the port Koyeb gives the service and set the same value in a `PORT` variable (for example `8000`), with the **HTTP** protocol, and set the health check path to `/health`.
5. Pick an instance type that stays on, then deploy.

### Railway

1. [Star](https://github.com/cheekydavy/mbuvi-md) and [fork](https://github.com/cheekydavy/mbuvi-md/fork) this repository, then on [railway.app](https://railway.app) choose **New Project → Deploy from GitHub repo** and select your fork.
2. Open the service's **Variables** tab and add `SESSION_ID`, `OWNER_NUMBER`, `DATABASE_URL` and any optional variables. You can also add a Postgres database from the same project and use its connection string.
3. Railway detects Node.js and runs `npm start`. Railway sets `PORT` for you.

### Fly.io

```bash
git clone https://github.com/cheekydavy/mbuvi-md.git && cd mbuvi-md
# edit fly.toml: change `app = ...` to a name that is unique to you
fly launch --no-deploy --copy-config
fly secrets set SESSION_ID="..." OWNER_NUMBER="2547..." DATABASE_URL="postgresql://..."
fly deploy
```

`fly.toml` already sets `PORT=8080` and keeps one machine running.

### Any VPS (Ubuntu / Debian)

```bash
# 1. Node.js 22 and ffmpeg
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs ffmpeg git

# 2. the bot
git clone https://github.com/cheekydavy/mbuvi-md.git
cd mbuvi-md
npm install
cp .env.example .env && nano .env      # fill in the values

# 3. keep it running (restarts after crashes and reboots)
sudo npm install -g pm2
pm2 start index.js --name mbuvi-md --node-args="--env-file=.env"
pm2 save && pm2 startup
```

Check it with `pm2 logs mbuvi-md`.

### Docker

```bash
git clone https://github.com/cheekydavy/mbuvi-md.git && cd mbuvi-md
cp .env.example .env && nano .env
docker build -t mbuvi-md .
docker run -d --name mbuvi-md --restart unless-stopped --env-file .env -p 8080:8080 -e PORT=8080 mbuvi-md
docker logs -f mbuvi-md
```

### Other hosts

Anything that runs a long-lived Node.js 22 process works: set the variables, build with `npm install`, start with `node index.js`, and expose `PORT` if the host asks for a web port. Free "serverless" and "sleeping" plans are not suitable.

---

## 🔧 Environment variables

Set these on your host (or in `.env` locally). `.env.example` has the full list with explanations.

| Variable | Required | What it is |
|---|---|---|
| `SESSION_ID` | ✅ | Your WhatsApp session ID from the [pairing site](https://mbuvisessions.kensync.co.ke) |
| `OWNER_NUMBER` | ✅ | Your WhatsApp number with country code, digits only (`254712345678`) |
| `DATABASE_URL` | ✅ | Postgres connection string. Saves settings and keeps the session across restarts |
| `YTDL_API_URL` | for downloads | Address of your downloader API (used by `.play .video .tiktok .ig .fb`) |
| `GEMINI_API_KEY` | for `.gpt` | Google Gemini key from [AI Studio](https://aistudio.google.com/apikey) |
| `BOT_ID` | no | Short unique name for this bot inside the database (default `bot_1`). Set it when several bots share one database |
| `PORT` | no | Web port for the health check. Hosts set it for you (Fly.io: `8080`) |
| `PG_POOL_MAX` | no | Max database connections (default 4; use 1 or 2 with many bots on one database) |
| `WELCOME_MESSAGE` | no | `0` skips the one-time "online" message sent to your chat on a new session |
| `VERBOSE` | no | `1` shows all console output for debugging |

If `DATABASE_URL` is missing the bot still starts, but it stores the session in local files, which most hosts delete on every restart.

---

## 💻 Run it on your computer

```bash
git clone https://github.com/cheekydavy/mbuvi-md.git
cd mbuvi-md
npm install
cp .env.example .env     # fill in SESSION_ID, OWNER_NUMBER, DATABASE_URL
npm run start:local
```

Needs Node.js 22 or newer. On Windows, run it inside WSL, or use a VPS. Stop the bot with `Ctrl+C`.

---

## 🔄 Updating

- **Heroku, Render, Koyeb, Railway:** sync your fork (or `git pull`) and redeploy.
- **Fly.io:** `git pull` then `fly deploy`.
- **VPS:** `git pull && npm install && pm2 restart mbuvi-md`.
- **Docker:** `git pull`, rebuild the image and recreate the container.

Your session and settings live in the database, so updates never log you out.

---

## 🩺 Troubleshooting

| Problem | What to do |
|---|---|
| **The bot does not answer at all** | Check the logs. You should see `[wa] ✅ connected as ...`. If you see `disconnected: loggedOut`, the session was removed in WhatsApp: get a new session ID, set it, and redeploy |
| **The first message gets no reply** | A brand-new session has to set up encryption with your phone. The bot sends you an "online" message when it connects; once you see it, commands work. If not, send the command again after a few seconds |
| **`Another instance is using this session`** | The same session ID is running somewhere else (another host, your computer, or the pairing site). Stop the other one |
| **Songs and videos do not download** | `YTDL_API_URL` is missing or the downloader service is down |
| **`.gpt` says it is not configured** | Set `GEMINI_API_KEY` |
| **Commands stopped after I changed the prefix** | Use the new prefix. If you forgot it, the bot's menu and `.checkvars` show it |
| **It disconnects every few hours on a free host** | The host is putting your app to sleep. Use an always-on plan |
| **I want to see what the bot is doing** | Set `VERBOSE=1` (everything) or `LOG_MESSAGES=1` (every incoming message) |

---

## 🧩 How it works

```
index.js            connection, message handling, settings, health check
command.js          the tiny command registry plugins use
plugins/            one file per feature (add a file here to add commands)
lib/authState.js    stores the WhatsApp session in Postgres (kept in memory, saved in batches)
lib/database.js     bot settings, loaded once and cached in memory
lib/ytdl.js         downloader client with a short-lived file cache
lib/log.js          keeps the logs short and readable
```

**Add your own command:** create `plugins/hello.js`:

```js
const { cmd } = require('../command');

cmd({
  pattern: 'hello',
  desc: 'Says hello',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { reply, pushname }) => {
  await reply(`Hello ${pushname}!`);
});
```

Restart the bot and `.hello` works. The handler also receives `from`, `q` (text after the command), `args`, `isOwner`, `sender` and more. Use `category: 'owner'` to restrict a command to the owner.

---

## 🔐 Security

- **Never share your session ID.** Anyone who has it can take over your WhatsApp account. If it leaks, remove the linked device in WhatsApp (*Settings → Linked devices*) and create a new session.
- Do not paste it into chats or commit it to Git. `.env` is already in `.gitignore`.
- Use `.setvar MODE private` if you only want yourself to use the bot.
- Keep your database URL and API keys private as well.
- The bot's web server never shows your phone number: `/` and `/health` return plain text, and `/status` returns only the connection state.

---

## 📞 Contact

Built by **Mbuvi Tech** · GitHub: [@cheekydavy](https://github.com/cheekydavy) · Issues and ideas: [open an issue](https://github.com/cheekydavy/mbuvi-md/issues)

---

## ⚠️ Disclaimer

Mbuvi MD is an independent project and is **not affiliated with, endorsed by or connected to WhatsApp or Meta**. It uses an unofficial library to connect to WhatsApp, and WhatsApp can restrict or ban accounts that automate messages or send spam. Use it responsibly, avoid bulk or unsolicited messaging, and consider using a secondary number. You are responsible for how you use it.

## License

[MIT](LICENSE) © 2026 David Mbuvi (Mbuvi Tech)
