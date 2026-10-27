const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
} = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('pino');
const express = require('express');
const { readEnv, getConfig, seedFromEnv, ensureTable, ensureDeployTime } = require('./lib/database');
const { sms } = require('./lib/msg');
const config = require('./config');
const { commands } = require('./command');

global.startTime = Date.now();
global.deployTime = global.startTime;

const lidPhoneCache = new Map();

global.resolveLid = async (lidJid, conn, sessionPath) => {
  if (!lidJid || !lidJid.endsWith('@lid')) return lidJid;
  const lidNum = lidJid.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!lidNum) return lidJid;
  const cached = lidPhoneCache.get(lidNum);
  if (cached) return cached + '@s.whatsapp.net';
  try {
    const fromStore = await conn?.signalRepository?.lidMapping?.getPNForLID(lidJid);
    if (fromStore) {
      const num = fromStore.split('@')[0].replace(/\D/g, '');
      if (num) { lidPhoneCache.set(lidNum, num); return num + '@s.whatsapp.net'; }
    }
  } catch (_) {}
  try {
    const revFile = path.join(sessionPath, `lid-mapping-${lidNum}_reverse.json`);
    if (fs.existsSync(revFile)) {
      const jid = JSON.parse(fs.readFileSync(revFile, 'utf-8'));
      const num = String(jid).split('@')[0].replace(/\D/g, '');
      if (num && num !== lidNum) { lidPhoneCache.set(lidNum, num); return num + '@s.whatsapp.net'; }
    }
  } catch (_) {}
  return lidJid;
};

global.resolveLidToNumber = async (lidJid, conn, sessionPath) => {
  const resolved = await global.resolveLid(lidJid, conn, sessionPath);
  return resolved.split('@')[0].replace(/\D/g, '');
};

setImmediate(async () => {
  try {
    global.deployTime = await ensureDeployTime();
    const age = Date.now() - global.deployTime;
    const days = Math.floor(age / 86400000);
    console.log(`[Deploy] running for ${days}d since first boot`);
  } catch (e) {
    console.error('[Deploy] Could not load deploy time:', e.message);
  }
});

;(function printBaileysFingerprint() {
  try {
    const baileysRoot = path.join(__dirname, 'node_modules', '@whiskeysockets', 'baileys');
    let version = 'unknown';
    try { const pkg = JSON.parse(fs.readFileSync(path.join(baileysRoot, 'package.json'), 'utf8')); version = pkg.version || 'unknown'; } catch (_) {}
    let recvHash = 'file-not-found';
    try { recvHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(baileysRoot, 'lib', 'Socket', 'messages-recv.js'))).digest('hex').slice(0, 16); } catch (_) {}
    let sendHash = 'file-not-found';
    try { sendHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(baileysRoot, 'lib', 'Socket', 'messages-send.js'))).digest('hex').slice(0, 16); } catch (_) {}
    console.log('');
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║        🔬  BAILEYS FINGERPRINT REPORT            ║');
    console.log('╠══════════════════════════════════════════════════╣');
    console.log(`║  Version       : ${version.padEnd(32)}║`);
    console.log(`║  recv.js hash  : ${recvHash.padEnd(32)}║`);
    console.log(`║  send.js hash  : ${sendHash.padEnd(32)}║`);
    console.log('╚══════════════════════════════════════════════════╝');
    console.log('');
  } catch (e) {
    console.error('[Fingerprint] Error:', e.message);
  }
})();

const recentMessageIds = new Map();
const DEDUP_TTL_MS = 10000;

function isDuplicate(botId, msgId, from, fromMe) {
  if (from === 'status@broadcast') return false;
  if (fromMe) return false;
  if (!recentMessageIds.has(botId)) recentMessageIds.set(botId, new Map());
  const seen = recentMessageIds.get(botId);
  const now = Date.now();
  for (const [id, ts] of seen.entries()) { if (now - ts > DEDUP_TTL_MS) seen.delete(id); }
  if (seen.has(msgId)) return true;
  seen.set(msgId, now);
  return false;
}

function safeStringify(obj, maxLen = 800) {
  try {
    const s = JSON.stringify(obj, (k, v) => {
      if (v instanceof Uint8Array || Buffer.isBuffer(v)) return `<Buffer len=${v.length}>`;
      return v;
    }, 2);
    return s.length > maxLen ? s.slice(0, maxLen) + '...[truncated]' : s;
  } catch (_) { return String(obj); }
}

function extractButtonId(msg) {
  const raw = msg?.message;
  if (!raw) return null;

  const keys = Object.keys(raw);

    if (raw.buttonsResponseMessage?.selectedButtonId) {
    return raw.buttonsResponseMessage.selectedButtonId;
  }

  if (raw.interactiveResponseMessage) {
    console.log(`[BTN-PROBE] found interactiveResponseMessage`);
    const ir = raw.interactiveResponseMessage;
    console.log(`[BTN-PROBE] interactiveResponseMessage: ${safeStringify(ir)}`);
    const nf = ir.nativeFlowResponseMessage;
    if (nf?.paramsJson) {
      try {
        const p = JSON.parse(nf.paramsJson);
        console.log(`[BTN-PROBE] paramsJson parsed: ${safeStringify(p)}`);
        if (p.id) return p.id;
      } catch (e) { console.log(`[BTN-PROBE] paramsJson parse error: ${e.message}`); }
    }
  if (ir.selectedId) return ir.selectedId;
  if (ir.selectedDisplayText) return ir.selectedDisplayText;
  }

  for (const key of keys) {
    const val = raw[key];
      if (val && typeof val === 'object') {
      if (val.selectedButtonId) { return val.selectedButtonId; }
      if (val.selectedId) { return val.selectedId; }
      if (val.nativeFlowResponseMessage?.paramsJson) {
        try {
          const p = JSON.parse(val.nativeFlowResponseMessage.paramsJson);
          if (p.id) { return p.id; }
        } catch (_) {}
      }
    }
  }

  return null;
}

const plugins = fs.readdirSync(path.join(__dirname, 'plugins')).filter(f => f.endsWith('.js'));
for (const file of plugins) require(`./plugins/${file}`);

const app = express();
const port = process.env.PORT || 5000;

function loadSessionEnvs() {
  const sessions = [];
  let i = 1;
  while (true) {
    const sid = (process.env[`SESSION_ID_${i}`] || '').trim();
    if (!sid) break;
    const owner = (process.env[`OWNER_${i}`] || '').trim();
    sessions.push({ sessionBase64: sid, ownerNumber: owner });
    i++;
  }
  if (sessions.length > 0) {
    console.log(`[Sessions] Loaded ${sessions.length} session(s) from SESSION_ID_1..${i - 1}`);
    return sessions;
  }
  return [];
}

const loadedSessions = loadSessionEnvs();
if (loadedSessions.length === 0) console.warn('[Warning] No SESSION_ID_N env vars found.');

function parseSessions() {
  const sessions = [];
  for (let i = 0; i < loadedSessions.length; i++) {
    const botId = `bot_${i + 1}`;
    const { sessionBase64, ownerNumber } = loadedSessions[i];
    const sessionPath = `./temp/auth_${botId}`;
    if (!fs.existsSync(sessionPath)) fs.mkdirSync(sessionPath, { recursive: true });
    try {
      const sessionData = JSON.parse(Buffer.from(sessionBase64, 'base64').toString('utf-8'));
      fs.writeFileSync(`${sessionPath}/creds.json`, JSON.stringify(sessionData, null, 2));
      sessions.push({ botId, sessionPath, ownerNumber });
      console.log(`[Session] ${botId} loaded (owner: ${ownerNumber || 'not set'})`);
    } catch (e) {
      console.error(`[Session Error] ${botId}: ${e.message}`);
    }
  }
  return sessions;
}

async function connectToWA(botId, sessionPath, ownerNumber) {
  let alwaysOnline = true;
  try { const envConfig = await readEnv(botId); alwaysOnline = envConfig.ALWAYS_ONLINE; } catch (e) { console.error(`[${botId}] readEnv failed: ${e.message}`); }

  console.log(`[${botId}] ALWAYS_ONLINE: ${alwaysOnline}`);
  console.log(`[${botId}] Connecting...`);

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestWaWebVersion();

  const conn = makeWASocket({
    logger: P({ level: process.env.BAILEYS_LOG_LEVEL || 'silent' }),
    printQRInTerminal: true,
    browser: ['MyApp', 'Ubuntu', 'Chrome'],
    syncFullHistory: true,
    auth: state,
    version,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 30000,
  });

  conn.botId = botId;
  conn._sessionPath = sessionPath;

  conn.ev.on('lid-mapping.update', (map) => {
    for (const [lid, pn] of Object.entries(map)) {
      const lidNum = lid.split('@')[0].split(':')[0].replace(/\D/g, '');
      const phone = String(pn).split('@')[0].split(':')[0].replace(/\D/g, '');
      if (lidNum && phone) lidPhoneCache.set(lidNum, phone);
    }
  });

  conn.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    console.log(`[${botId}] Connection: ${connection}`);
    if (connection === 'close') {
      setBotState(botId, 'close');
      if (lastDisconnect.error?.output.statusCode !== DisconnectReason.loggedOut) {
        connectToWA(botId, sessionPath, ownerNumber).catch(e => console.error(`[${botId}] Reconnect failed: ${e.message}`));
      }
    } else if (connection === 'open') {
      setBotState(botId, 'open');
      console.log(`[${botId}] Connected!`);
      try { await ensureTable(); await seedFromEnv(botId, {}, ownerNumber); } catch (e) { console.error(`[${botId}] Seed error: ${e.message}`); }
      if (alwaysOnline) {
        setInterval(async () => {
          try { if (conn.user && conn.ws?.readyState === 1) await conn.sendPresenceUpdate('available'); } catch (e) { console.error(`[${botId}] Presence error: ${e.message}`); }
        }, 10000);
      }
    }
  });

  conn.ev.on('creds.update', saveCreds);

  conn.ev.on('messages.upsert', async (mek) => {
    const msg = mek.messages[0];
    const msgId = msg?.key?.id;
    const from0 = msg?.key?.remoteJid || '';
    const fromMe = msg?.key?.fromMe || false;

    if (msgId && isDuplicate(botId, msgId, from0, fromMe)) {
      return;
    }

    const msgKeys = msg?.message ? Object.keys(msg.message) : [];
    if (msgKeys.some(k => k.includes('Response') || k.includes('response') || k.includes('button') || k.includes('Button') || k.includes('interactive') || k.includes('Interactive'))) {
      console.log(`[MSG-DUMP] fromMe=${fromMe} keys=${msgKeys.join(',')}`);
      console.log(`[MSG-DUMP] full message: ${safeStringify(msg.message)}`);
    }

    let cfg;
    try { cfg = await getConfig(botId); } catch (e) { console.error(`[${botId}] getConfig failed: ${e.message}`); return; }

    const buttonId = extractButtonId(msg);

    if (buttonId) {
      const from = msg.key.remoteJid;
      const rawSender = msg.key.fromMe ? conn.user.id : msg.key.participant || msg.key.remoteJid;
      const resolvedSender = rawSender.endsWith('@lid') ? await global.resolveLid(rawSender, conn, sessionPath) : rawSender;
      const sender = resolvedSender;
      const senderNumber = sender.split('@')[0].split(':')[0];
      const botNumber = conn.user.id.split(':')[0];
      const botNumber2 = conn.user.id;
      const pushname = msg.pushName || 'unknown';
      const isOwner = senderNumber === cfg.OWNER_NUMBER || senderNumber === botNumber;

      const reply = async (text) => {
        try { await sms(conn, from, text, msg, { timeout: 60000 }); } catch (e) { console.error(`[${botId}] Reply error: ${e.message}`); }
      };

      console.log(`[${botId}] Button: ${buttonId}`);

      if (buttonId.startsWith('artist_song_')) {
        try { const { handleSongPick } = require('./plugins/artist'); await handleSongPick(conn, msg, { from, buttonId, quoted: msg, botId }); } catch (e) { await reply(`Error: ${e.message}`); }
        return;
      }

      if (buttonId.startsWith('artist_dl_')) {
        try { const { handleDownload } = require('./plugins/artist'); await handleDownload(conn, msg, { from, buttonId, quoted: msg, botId }); } catch (e) { await reply(`Error: ${e.message}`); }
        return;
      }

      let commandPattern = buttonId;

      if (buttonId.endsWith('_btn')) {
        commandPattern = buttonId.slice(0, -4);
      } else if (buttonId.startsWith('video_')) {
        commandPattern = 'video_';
      } else if (buttonId.startsWith('tiktok_audio_') || buttonId.startsWith('tiktok_video_')) {
        commandPattern = buttonId.startsWith('tiktok_audio_') ? 'tiktok_audio' : 'tiktok_video';
      } else if (buttonId.startsWith('ig_sd_') || buttonId.startsWith('ig_hd_')) {
        commandPattern = buttonId.split('_').slice(0, 2).join('_');
      } else if (buttonId.startsWith('ig_audio_') || buttonId.startsWith('ig_video_')) {
        commandPattern = buttonId.split('_').slice(0, 2).join('_');
      } else if (buttonId.startsWith('media_audio_') || buttonId.startsWith('media_video_')) {
        commandPattern = buttonId.split('_').slice(0, 2).join('_');
      } else if (buttonId.startsWith('audio_mp3_') || buttonId.startsWith('audio_doc_')) {
        commandPattern = buttonId.split('_').slice(0, 2).join('_');
      } else if (buttonId.startsWith('setvar_')) {
        commandPattern = 'setvar';
      }

      console.log(`[${botId}] Routing "${buttonId}" → "${commandPattern}"`);

      const matchedCmd = commands.find(c => c.pattern === commandPattern || (c.alias && c.alias.includes(commandPattern)));
      if (!matchedCmd) {
        console.error(`[${botId}] No command matched for "${commandPattern}"`);
        await reply(`Unknown command: ${commandPattern}`);
        return;
      }

      if (matchedCmd.category === 'owner' && !isOwner) { await reply('This command is restricted to the bot owner only.'); return; }

      const args = buttonId.split('_').slice(2);
      const q = args.join('_');

      try {
        await matchedCmd.function(conn, msg, msg, {
          from, quoted: msg, body: buttonId, isCmd: true, command: commandPattern,
          args, q, sender, senderNumber, botNumber2, botNumber, pushname, isOwner, reply, botId
        });
      } catch (e) {
        console.error(`[${botId}] Button handler error "${commandPattern}": ${e.message}`);
        await reply(`Error: ${e.message}`);
      }
      return;
    }

    if (from0 === 'status@broadcast') {
      try { await conn.readMessages([msg.key]); } catch (_) {}
      return;
    }

    if (!msg.message) return;

    const m = msg;
    const from = from0;
    const rawSender = fromMe ? conn.user.id : msg.key.participant || from0;
    const resolvedSender = rawSender.endsWith('@lid') ? await global.resolveLid(rawSender, conn, sessionPath) : rawSender;
    const sender = resolvedSender;
    const senderNumber = sender.split('@')[0].split(':')[0];
    const botNumber = conn.user.id.split(':')[0];
    const botNumber2 = conn.user.id;
    const pushname = msg.pushName || 'unknown';
    const quotedMsg = msg.message.extendedTextMessage?.contextInfo?.quotedMessage || null;
    const body = msg.message.conversation ||
      msg.message.imageMessage?.caption ||
      msg.message.videoMessage?.caption ||
      msg.message.extendedTextMessage?.text ||
      (quotedMsg && (quotedMsg.conversation || quotedMsg.imageMessage?.caption || quotedMsg.videoMessage?.caption || quotedMsg.extendedTextMessage?.text)) || '';

    const prefix = cfg.PREFIX;
    const isCmd = body.startsWith(prefix);
    if (!isCmd) return;

    const parts = body.slice(prefix.length).trim().split(/ +/);
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);
    const q = args.join(' ');

    const reply = async (text) => {
      try { await sms(conn, from, text, msg, { timeout: 60000 }); } catch (e) { console.error(`[${botId}] Reply error: ${e.message}`); }
    };

    const matchedCmd = commands.find(c => c.pattern === command || (c.alias && c.alias.includes(command)));
    if (!matchedCmd) return;

    const isOwner = senderNumber === cfg.OWNER_NUMBER || senderNumber === botNumber;
    if (matchedCmd.category === 'owner' && !isOwner) { await reply('This command is restricted to the bot owner only.'); return; }

    try {
      await matchedCmd.function(conn, msg, m, {
        from, quoted: msg, body, isCmd, command, args, q, sender,
        senderNumber, botNumber2, botNumber, pushname, isOwner, reply, botId
      });
    } catch (e) {
      console.error(`[${botId}] Command error "${command}": ${e.message}`);
      await reply(`Error: ${e.message}`);
    }
  });
}

async function startSessions(sessions) {
  for (const session of sessions) {
    try { await connectToWA(session.botId, session.sessionPath, session.ownerNumber); } catch (e) { console.error(`[Session] ${session.botId} failed: ${e.message}`); }
    await new Promise(r => setTimeout(r, 3000));
  }
}

const botStatus = {};
loadedSessions.forEach((_, idx) => { botStatus[`bot_${idx + 1}`] = { state: 'starting', connectedAt: null }; });

function setBotState(botId, state) {
  if (!botStatus[botId]) botStatus[botId] = {};
  botStatus[botId].state = state;
  botStatus[botId].connectedAt = state === 'open' ? Date.now() : null;
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'dashboard.html')));

app.get('/status', (req, res) => {
  const bots = loadedSessions.map(({ ownerNumber }, idx) => {
    const botId = `bot_${idx + 1}`;
    const info = botStatus[botId] || {};
    return { botId, owner: ownerNumber || 'not set', state: info.state || 'unknown', connectedAt: info.connectedAt || null };
  });
  res.json({ app: 'MBUVI MD', uptimeMs: Date.now() - global.startTime, deployMs: Date.now() - global.deployTime, totalBots: loadedSessions.length, onlineBots: bots.filter(b => b.state === 'open').length, bots });
});

app.get('/sessions', (req, res) => {
  if (!loadedSessions.length) return res.json({ count: 0, sessions: [] });
  res.json({ count: loadedSessions.length, sessions: loadedSessions.map(({ sessionBase64, ownerNumber }, idx) => ({ bot: `bot_${idx + 1}`, env_var: `SESSION_ID_${idx + 1}`, owner: ownerNumber || 'not set', session_hint: `${sessionBase64.slice(0, 8)}...${sessionBase64.slice(-8)}` })) });
});

app.listen(port, '0.0.0.0', () => console.log(`Server running on port ${port}`));

const sessions = parseSessions();
if (sessions.length > 0) startSessions(sessions);
else console.log('[Info] No valid sessions. Health check only.');
