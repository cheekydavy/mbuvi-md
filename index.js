const { say } = require('./lib/log'); // must be first: it mutes noisy console output
const {
  default: makeWASocket,
  DisconnectReason,
  fetchLatestWaWebVersion,
  proto,
} = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');
const P = require('pino');
const express = require('express');
const {
  BOT_ID,
  loadConfig,
  getConfigSync,
  seedFromEnv,
  ensureDeployTime,
} = require('./lib/database');
const { loadAuth } = require('./lib/authState');
const { sms } = require('./lib/msg');
const { commands } = require('./command');

global.startTime = Date.now();
global.deployTime = global.startTime;

const logger = P({ level: process.env.BAILEYS_LOG_LEVEL || 'silent' });
const LOCAL_AUTH_DIR = './temp/auth_local';
const MAX_MSG_AGE_SEC = Number(process.env.MAX_MSG_AGE_SEC || 0); // opt-in: ignore commands older than N seconds (0 = off)
const DEBUG_BTN = !!process.env.DEBUG_BTN;
const LOG_MESSAGES = process.env.LOG_MESSAGES === '1'; // debugging: log every incoming message (also needs lib/log.js unmuted)

// ------------------------------------------------------------------ LID helpers (used by plugins)

const lidPhoneCache = new Map();

global.resolveLid = async (lidJid, conn, sessionPath) => {
  if (!lidJid || !lidJid.endsWith('@lid')) return lidJid;
  const lidNum = lidJid.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!lidNum) return lidJid;
  const cached = lidPhoneCache.get(lidNum);
  if (cached) return cached + '@s.whatsapp.net';
  try {
    const fromStore = await Promise.race([
      conn?.signalRepository?.lidMapping?.getPNForLID(lidJid),
      new Promise((resolve) => setTimeout(() => resolve(null), 3000)), // never let a lookup stall a command
    ]);
    if (fromStore) {
      const num = fromStore.split('@')[0].replace(/\D/g, '');
      if (num) { lidPhoneCache.set(lidNum, num); return num + '@s.whatsapp.net'; }
    }
  } catch (_) {}
  if (sessionPath) {
    try {
      const revFile = path.join(sessionPath, `lid-mapping-${lidNum}_reverse.json`);
      if (fs.existsSync(revFile)) {
        const jid = JSON.parse(fs.readFileSync(revFile, 'utf-8'));
        const num = String(jid).split('@')[0].replace(/\D/g, '');
        if (num && num !== lidNum) { lidPhoneCache.set(lidNum, num); return num + '@s.whatsapp.net'; }
      }
    } catch (_) {}
  }
  return lidJid;
};

global.resolveLidToNumber = async (lidJid, conn, sessionPath) => {
  const resolved = await global.resolveLid(lidJid, conn, sessionPath);
  return resolved.split('@')[0].replace(/\D/g, '');
};

// ------------------------------------------------------------------ plugins + O(1) command lookup

const plugins = fs.readdirSync(path.join(__dirname, 'plugins')).filter((f) => f.endsWith('.js'));
for (const file of plugins) require(`./plugins/${file}`);

const commandMap = new Map();
for (const c of commands) {
  if (c.pattern && !commandMap.has(c.pattern)) commandMap.set(c.pattern, c);
  if (Array.isArray(c.alias)) for (const a of c.alias) if (!commandMap.has(a)) commandMap.set(a, c);
}
say(`[boot] bot "${BOT_ID}" starting, ${commands.length} commands loaded`);

// ------------------------------------------------------------------ message helpers

const DEDUP_TTL_MS = 10000;
const recentMessageIds = new Map(); // insertion-ordered, so expired ids are always at the front

function isDuplicate(msgId, from, fromMe) {
  if (from === 'status@broadcast' || fromMe) return false;
  const now = Date.now();
  for (const [id, ts] of recentMessageIds) {
    if (now - ts > DEDUP_TTL_MS) recentMessageIds.delete(id);
    else break;
  }
  if (recentMessageIds.has(msgId)) return true;
  recentMessageIds.set(msgId, now);
  return false;
}

function tsOf(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toNumber === 'function') return v.toNumber();
  return Number(v) || 0;
}

function isStale(msg) {
  if (!MAX_MSG_AGE_SEC) return false;
  const ts = tsOf(msg.messageTimestamp);
  return ts > 0 && Date.now() / 1000 - ts > MAX_MSG_AGE_SEC;
}

const deletedMessageCache = new Map();
const DELETED_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DELETED_CACHE_MAX = 2000;

function messageCacheKey(key = {}) {
  return key.remoteJid && key.id ? `${key.remoteJid}\u0000${key.id}` : '';
}

function rememberForAntiDelete(msg) {
  if (!getConfigSync().ANTI_DELETE) {
    deletedMessageCache.clear();
    return;
  }
  if (!msg?.message || msg.key?.fromMe || msg.key?.remoteJid === 'status@broadcast') return;
  const cacheKey = messageCacheKey(msg.key);
  if (!cacheKey) return;
  const now = Date.now();
  for (const [key, entry] of deletedMessageCache) {
    if (now - entry.at > DELETED_CACHE_TTL_MS) deletedMessageCache.delete(key);
    else break;
  }
  deletedMessageCache.set(cacheKey, { msg, at: now });
  while (deletedMessageCache.size > DELETED_CACHE_MAX) deletedMessageCache.delete(deletedMessageCache.keys().next().value);
}

global.clearAntiDeleteCache = () => deletedMessageCache.clear();

function unwrapDeletedContent(message) {
  let content = message || {};
  for (let i = 0; i < 4; i++) {
    const inner = content.ephemeralMessage?.message || content.viewOnceMessage?.message ||
      content.viewOnceMessageV2?.message || content.viewOnceMessageV2Extension?.message ||
      content.documentWithCaptionMessage?.message;
    if (!inner) break;
    content = inner;
  }
  return content;
}

async function notifyDeletedMessage(conn, item) {
  const cfg = getConfigSync();
  if (!cfg.ANTI_DELETE || !cfg.OWNER_NUMBER) return;
  const key = item?.update?.key || item?.key;
  const cacheKey = messageCacheKey(key);
  const cached = cacheKey && deletedMessageCache.get(cacheKey);
  if (!cached) return;
  deletedMessageCache.delete(cacheKey);

  const msg = cached.msg;
  const originalKey = msg.key || {};
  const chatJid = originalKey.remoteJid || '';
  let senderJid = originalKey.participant || originalKey.participantAlt || chatJid;
  if (senderJid.endsWith('@lid')) {
    try { senderJid = await global.resolveLid(senderJid, conn, conn._sessionPath); } catch (_) {}
  }
  let chatName = chatJid;
  if (chatJid.endsWith('@g.us')) {
    try { chatName = (await conn.groupMetadata(chatJid)).subject || chatJid; } catch (_) {}
  }
  const senderNumber = String(senderJid).split('@')[0].split(':')[0];
  const context = `🗑️ *Deleted message*\nFrom: ${senderNumber}\nChat: ${chatName}${chatJid.endsWith('@g.us') ? ` (${chatJid})` : ''}`;
  const ownerJid = `${cfg.OWNER_NUMBER.replace(/\D/g, '')}@s.whatsapp.net`;
  const content = unwrapDeletedContent(msg.message);
  const text = content.conversation || content.extendedTextMessage?.text || content.imageMessage?.caption ||
    content.videoMessage?.caption || content.documentMessage?.caption || content.documentWithCaptionMessage?.message?.documentMessage?.caption || '';

  try {
    await conn.sendMessage(ownerJid, { text: context });
    // Baileys' forward helper preserves supported content types, captions and media.
    await conn.sendMessage(ownerJid, { forward: msg, force: true });
  } catch (e) {
    console.error(`[${BOT_ID}] Could not forward deleted message ${originalKey.id}: ${e.message}`);
    const contentType = Object.keys(content).find((name) => name !== 'messageContextInfo') || 'message';
    await conn.sendMessage(ownerJid, { text: `${context}\n\n${text || `[Could not forward ${contentType} content.]`}` }).catch(() => {});
  }
}

function isRevokeUpdate(update) {
  const revoke = proto?.WebMessageInfo?.StubType?.REVOKE;
  return update?.update?.messageStubType === 'REVOKE' ||
    (revoke !== undefined && update?.update?.messageStubType === revoke);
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

  if (raw.buttonsResponseMessage?.selectedButtonId) return raw.buttonsResponseMessage.selectedButtonId;

  if (raw.interactiveResponseMessage) {
    const ir = raw.interactiveResponseMessage;
    if (DEBUG_BTN) console.log(`[BTN-PROBE] interactiveResponseMessage: ${safeStringify(ir)}`);
    const nf = ir.nativeFlowResponseMessage;
    if (nf?.paramsJson) {
      try {
        const p = JSON.parse(nf.paramsJson);
        if (p.id) return p.id;
      } catch (e) { if (DEBUG_BTN) console.log(`[BTN-PROBE] paramsJson parse error: ${e.message}`); }
    }
    if (ir.selectedId) return ir.selectedId;
    if (ir.selectedDisplayText) return ir.selectedDisplayText;
  }

  for (const key in raw) {
    const val = raw[key];
    if (val && typeof val === 'object') {
      if (val.selectedButtonId) return val.selectedButtonId;
      if (val.selectedId) return val.selectedId;
      if (val.nativeFlowResponseMessage?.paramsJson) {
        try {
          const p = JSON.parse(val.nativeFlowResponseMessage.paramsJson);
          if (p.id) return p.id;
        } catch (_) {}
      }
    }
  }
  return null;
}

function unwrapMessage(m) {
  // Messages you type from your own phone (e.g. in the "message yourself" chat) arrive wrapped in
  // deviceSentMessage; disappearing-chat messages arrive wrapped in ephemeralMessage. Unwrap them so
  // body/button detection and the plugins see the real content.
  for (let i = 0; i < 4 && m; i++) {
    const inner = m.deviceSentMessage?.message || m.ephemeralMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m;
}

function getBody(msg) {
  const m = msg.message;
  const quotedMsg = m.extendedTextMessage?.contextInfo?.quotedMessage || null;
  return m.conversation ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.extendedTextMessage?.text ||
    (quotedMsg && (quotedMsg.conversation || quotedMsg.imageMessage?.caption || quotedMsg.videoMessage?.caption || quotedMsg.extendedTextMessage?.text)) || '';
}

async function buildSender(conn, msg) {
  const rawSender = msg.key.fromMe ? conn.user.id : msg.key.participant || msg.key.remoteJid;
  // In groups your own messages come in with fromMe=false and your LID as participant; no lookup needed.
  const lidUser = (j) => String(j || '').split('@')[0].split(':')[0];
  const isMyLid = rawSender.endsWith('@lid') && conn.user?.lid && lidUser(rawSender) === lidUser(conn.user.lid);
  const sender = isMyLid
    ? conn.user.id
    : rawSender.endsWith('@lid') ? await global.resolveLid(rawSender, conn, conn._sessionPath) : rawSender;
  const senderNumber = sender.split('@')[0].split(':')[0];
  return { sender, senderNumber };
}

function makeReply(conn, from, msg) {
  return async (text) => {
    try { await sms(conn, from, text, msg); } catch (e) { console.error(`[${BOT_ID}] Reply error: ${e.message}`); }
  };
}

// AUTO_TYPING: show "typing..." in the chat while a command is running
async function withTyping(conn, from, cfg, fn) {
  if (!cfg.AUTO_TYPING) return fn();
  conn.sendPresenceUpdate('composing', from).catch(() => {});
  try {
    return await fn();
  } finally {
    conn.sendPresenceUpdate('paused', from).catch(() => {});
  }
}

function buttonToCommand(buttonId) {
  if (buttonId.endsWith('_btn')) return buttonId.slice(0, -4);
  if (buttonId.startsWith('video_')) return 'video_';
  if (buttonId.startsWith('tiktok_audio_')) return 'tiktok_audio';
  if (buttonId.startsWith('tiktok_video_')) return 'tiktok_video';
  if (buttonId.startsWith('ig_sd_') || buttonId.startsWith('ig_hd_') ||
      buttonId.startsWith('ig_audio_') || buttonId.startsWith('ig_video_') ||
      buttonId.startsWith('media_audio_') || buttonId.startsWith('media_video_') ||
      buttonId.startsWith('audio_mp3_') || buttonId.startsWith('audio_doc_')) {
    return buttonId.split('_').slice(0, 2).join('_');
  }
  if (buttonId.startsWith('setvar_')) return 'setvar';
  return buttonId;
}

async function handleButton(conn, msg, buttonId, cfg) {
  const from = msg.key.remoteJid;
  const { sender, senderNumber } = await buildSender(conn, msg);
  const botNumber = conn.user.id.split(':')[0];
  const botNumber2 = conn.user.id;
  const pushname = msg.pushName || 'unknown';
  const isOwner = senderNumber === cfg.OWNER_NUMBER || senderNumber === botNumber;
  const reply = makeReply(conn, from, msg);
  const botId = BOT_ID;

  if (cfg.MODE === 'private' && !isOwner) return; // private mode: only the owner can use the bot

  if (buttonId.startsWith('artist_song_')) {
    try { const { handleSongPick } = require('./plugins/artist'); await handleSongPick(conn, msg, { from, buttonId, quoted: msg, botId }); } catch (e) { await reply(`Error: ${e.message}`); }
    return;
  }
  if (buttonId.startsWith('artist_dl_')) {
    try { const { handleDownload } = require('./plugins/artist'); await handleDownload(conn, msg, { from, buttonId, quoted: msg, botId }); } catch (e) { await reply(`Error: ${e.message}`); }
    return;
  }

  const commandPattern = buttonToCommand(buttonId);
  const matchedCmd = commandMap.get(commandPattern);
  if (!matchedCmd) {
    console.error(`[${BOT_ID}] No command matched for "${commandPattern}" (button "${buttonId}")`);
    await reply(`Unknown command: ${commandPattern}`);
    return;
  }

  if (matchedCmd.category === 'owner' && !isOwner) { await reply('This command is restricted to the bot owner only.'); return; }

  say(`[cmd] button ${commandPattern} · ${senderNumber}${from.endsWith('@g.us') ? ' · group' : ''}`);

  const args = buttonId.split('_').slice(2);
  const q = args.join('_');

  try {
    await withTyping(conn, from, cfg, () => matchedCmd.function(conn, msg, msg, {
      from, quoted: msg, body: buttonId, isCmd: true, command: commandPattern,
      args, q, sender, senderNumber, botNumber2, botNumber, pushname, isOwner, reply, botId,
    }));
  } catch (e) {
    console.error(`[${BOT_ID}] Button handler error "${commandPattern}": ${e.message}`);
    await reply(`Error: ${e.message}`);
  }
}

let undecryptableLogged = 0;

function logIncoming(msg) {
  const k = msg.key || {};
  const kinds = msg.message
    ? Object.keys(msg.message).join(',')
    : `NO_CONTENT(stub=${msg.messageStubType}${msg.messageStubParameters ? ' ' + msg.messageStubParameters.join(',') : ''})`;
  const preview = msg.message ? getBody(msg).slice(0, 40).replace(/\s+/g, ' ') : '';
  console.log(`[${BOT_ID}] msg from=${(k.remoteJid || '').split('@')[0]} fromMe=${!!k.fromMe} kinds=${kinds} body="${preview}"`);
}

async function handleMessage(conn, msg) {
  const key = msg?.key;
  if (!key) return;
  const from = key.remoteJid || '';
  const fromMe = key.fromMe || false;

  // Auto-view statuses FIRST, and for every arrival, readable or not. A read receipt only needs the key, and
  // the first status from a contact usually cannot be decrypted yet (no sender key), so it used to be skipped.
  if (from === 'status@broadcast') {
    if (fromMe) return;
    if (!getConfigSync().AUTO_VIEW_STATUS) return;
    const participant = key.participant || key.participantAlt || msg.participant;
    if (!participant) return;
    try {
      await conn.readMessages([{ ...key, participant }]);
      if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> viewed status from ${String(participant).split('@')[0]}`);
    } catch (e) {
      console.error(`[${BOT_ID}] Status view failed: ${e.message}`);
    }
    return;
  }

  // A message that failed to decrypt is re-sent by WhatsApp under the SAME id once the sender key arrives
  // (this is what happens with the first message from a group member). It must not be remembered as a
  // duplicate, or the real message is dropped when it comes through a moment later.
  if (msg.messageStubType === 2 || msg.messageStubType === 'CIPHERTEXT') {
    if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> not readable yet, waiting for WhatsApp to resend it`);
    return;
  }

  if (key.id && isDuplicate(key.id, from, fromMe)) return;

  if (!msg.message) return; // could not be decrypted: logIncoming already printed it
  if (isStale(msg)) return;

  rememberForAntiDelete(msg);

  const cfg = getConfigSync();

  if (cfg.AUTO_READ && !fromMe) conn.readMessages([key]).catch(() => {});

  const buttonId = extractButtonId(msg);
  if (buttonId) return handleButton(conn, msg, buttonId, cfg);

  // hot path: plain chat exits here without touching the DB or resolving senders
  const body = getBody(msg);
  if (!body.startsWith(cfg.PREFIX)) {
    const setvarFlow = require('./plugins/setvar');
    if (setvarFlow.hasPendingForChat(from)) {
      const { senderNumber } = await buildSender(conn, msg);
      const ownerNumber = getConfigSync().OWNER_NUMBER;
      if (senderNumber === ownerNumber || senderNumber === conn.user.id.split(':')[0].replace(/\D/g, '')) {
        const reply = makeReply(conn, from, msg);
        const handled = await setvarFlow.handlePendingReply(conn, {
          from, senderNumber, reply, body, botId: BOT_ID,
        });
        if (handled) return;
      }
    }
    if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> ignored: does not start with prefix "${cfg.PREFIX}"`);
    return;
  }

  const parts = body.slice(cfg.PREFIX.length).trim().split(/ +/);
  const command = parts[0].toLowerCase();
  const matchedCmd = commandMap.get(command);
  if (!matchedCmd) {
    if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> ignored: no command named "${command}"`);
    return;
  }
  const args = parts.slice(1);
  const q = args.join(' ');
  const { sender, senderNumber } = await buildSender(conn, msg);
  const botNumber = conn.user.id.split(':')[0];
  const botNumber2 = conn.user.id;
  const pushname = msg.pushName || 'unknown';
  const isOwner = senderNumber === cfg.OWNER_NUMBER || senderNumber === botNumber;
  const reply = makeReply(conn, from, msg);

  if (cfg.MODE === 'private' && !isOwner) return; // private mode: only the owner can use the bot

  say(`[cmd] ${cfg.PREFIX}${command}${q ? ' ' + q.slice(0, 40) : ''} · ${senderNumber}${from.endsWith('@g.us') ? ' · group' : ''}`);

  if (matchedCmd.category === 'owner' && !isOwner) { await reply('This command is restricted to the bot owner only.'); return; }

  try {
    await withTyping(conn, from, cfg, () => matchedCmd.function(conn, msg, msg, {
      from, quoted: msg, body, isCmd: true, command, args, q, sender,
      senderNumber, botNumber2, botNumber, pushname, isOwner, reply, botId: BOT_ID,
    }));
  } catch (e) {
    console.error(`[${BOT_ID}] Command error "${command}": ${e.message}`);
    await reply(`Error: ${e.message}`);
  }
}

// ------------------------------------------------------------------ connection lifecycle (single socket)

const REASON_NAMES = Object.fromEntries(Object.entries(DisconnectReason).map(([name, value]) => [value, name]));

let sock = null;
let authCtx = null;
let ownerEnv = '';
let connecting = false;
let reconnectTimer = null;
let replacedCount = 0;
const botState = { state: 'starting', connectedAt: null };

function setState(state) {
  botState.state = state;
  botState.connectedAt = state === 'open' ? Date.now() : null;
}

function reconnect(delayMs) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToWA().catch((e) => {
      console.error(`[${BOT_ID}] Reconnect failed: ${e.message}`);
      reconnect(5000);
    });
  }, delayMs);
}

// A brand-new session has no encryption session with your own phone yet, so commands you type from your
// phone (self-chat) cannot be read and are dropped until one exists. Sending the first message ourselves
// creates it. Done once per session; set WELCOME_MESSAGE=0 to disable.
async function sendWelcomeOnce(conn) {
  try {
    const creds = authCtx && authCtx.state.creds;
    if (!creds || creds.xsuperWelcomed || process.env.WELCOME_MESSAGE === '0') return;
    await new Promise((r) => setTimeout(r, 4000));
    if (conn !== sock || botState.state !== 'open') return;
    const to = `${conn.user.id.split(':')[0].split('@')[0]}@s.whatsapp.net`;
    const prefix = getConfigSync().PREFIX;
    await conn.sendMessage(to, { text: `✅ *Mbuvi MD* is online.\nSend *${prefix}ping* to test or *${prefix}menu* for all commands.` });
    creds.xsuperWelcomed = true;
    await authCtx.saveCreds();
    say('[wa] welcome message sent to your chat');
  } catch (e) {
    console.error(`[${BOT_ID}] Welcome message failed (will retry on next connect): ${e.message}`);
  }
}

async function connectToWA() {
  if (connecting) return;
  connecting = true;
  try {
    if (sock) {
      try { sock.ev.removeAllListeners(); sock.end(undefined); } catch (_) {}
      sock = null;
    }

    let version;
    try { ({ version } = await fetchLatestWaWebVersion()); } catch (e) { console.error(`[${BOT_ID}] WA version fetch failed: ${e.message}`); }

    // same options as the original multi-session app
    const socketConfig = {
      logger,
      browser: ['MyApp', 'Ubuntu', 'Chrome'],
      syncFullHistory: true,
      auth: authCtx.state,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 30000,
    };
    if (version) socketConfig.version = version;

    const conn = makeWASocket(socketConfig);
    sock = conn;
    conn.botId = BOT_ID;
    conn._sessionPath = LOCAL_AUTH_DIR;

    conn.ev.on('creds.update', () => { authCtx.saveCreds().catch((e) => console.error(`[${BOT_ID}] saveCreds: ${e.message}`)); });

    conn.ev.on('lid-mapping.update', (map) => {
      for (const [lid, pn] of Object.entries(map)) {
        const lidNum = lid.split('@')[0].split(':')[0].replace(/\D/g, '');
        const phone = String(pn).split('@')[0].split(':')[0].replace(/\D/g, '');
        if (lidNum && phone) lidPhoneCache.set(lidNum, phone);
      }
    });

    conn.ev.on('connection.update', (update) => {
      if (conn !== sock) return;
      const { connection, lastDisconnect } = update;

      if (connection === 'close') {
        setState('close');
        const code = lastDisconnect?.error?.output?.statusCode;
        say(`[wa] disconnected: ${REASON_NAMES[code] || 'unknown'} (${code ?? 'no code'})`);
        if (code === DisconnectReason.loggedOut) {
          console.error(`[${BOT_ID}] Logged out by WhatsApp. Set a fresh SESSION_ID and restart.`);
          setState('loggedOut'); // shown in the admin page
          return;
        }
        if (code === DisconnectReason.connectionReplaced) {
          // Usually the pair-code site (or an old dyno) still holds this session for a moment. Wait and retry
          // instead of giving up for good; stop only if it keeps happening.
          replacedCount++;
          if (replacedCount > 8) {
            console.error(`[${BOT_ID}] Another instance keeps taking this session. Giving up: stop the other one and restart this app.`);
            setState('replaced');
            return;
          }
          console.error(`[${BOT_ID}] Another instance is using this session (connection replaced). Retrying in 30s (${replacedCount}/8).`);
          reconnect(30000);
          return;
        }
        reconnect(code === DisconnectReason.restartRequired ? 0 : 2000);
      } else if (connection === 'open') {
        replacedCount = 0;
        setState('open');
        const cfg = getConfigSync();
        say(`[wa] ✅ connected as ${String(conn.user?.id || '').split(':')[0]} | owner ${cfg.OWNER_NUMBER || 'not set'} | prefix "${cfg.PREFIX}"`);
        if (ownerEnv) seedFromEnv(BOT_ID, {}, ownerEnv).catch(() => {});
        sendWelcomeOnce(conn);
      }
    });

    // ANTI_CALL: reject incoming calls when the owner turned it on
    conn.ev.on('call', async (calls) => {
      if (!getConfigSync().ANTI_CALL) return;
      for (const call of calls) {
        if (call.status !== 'offer') continue;
        try {
          await conn.rejectCall(call.id, call.from);
          say(`[call] rejected a call from ${String(call.from).split('@')[0]}`);
        } catch (e) {
          console.error(`[${BOT_ID}] Could not reject call: ${e.message}`);
        }
      }
    });

    // Some accounts receive statuses as a top-level <status> stanza that Baileys only acks and never decodes.
    // View those too, and log what they look like so we can see it in the logs.
    conn.ws.on('CB:status', (node) => {
      if (!getConfigSync().AUTO_VIEW_STATUS) return;
      const a = (node && node.attrs) || {};
      if (LOG_MESSAGES) console.log(`[${BOT_ID}] status stanza attrs=${JSON.stringify(a)}`);
      const participant = a.participant || a.from;
      if (!a.id || !participant || !String(participant).includes('@') || participant === 'status@broadcast') return;
      conn.readMessages([{ remoteJid: 'status@broadcast', id: a.id, participant, fromMe: false }])
        .then(() => { if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> viewed status (stanza) from ${String(participant).split('@')[0]}`); })
        .catch((e) => console.error(`[${BOT_ID}] Status stanza view failed: ${e.message}`));
    });

    conn.ev.on('messages.upsert', (mek) => {
      if (LOG_MESSAGES) console.log(`[${BOT_ID}] upsert type=${mek.type} count=${mek.messages.length}`);
      for (const msg of mek.messages) {
        if (msg.message) msg.message = unwrapMessage(msg.message);
        if (LOG_MESSAGES) logIncoming(msg);
        // commands run concurrently: a slow download never blocks the next message
        handleMessage(conn, msg).catch((e) => console.error(`[${BOT_ID}] Message error: ${e.message}`));
      }
    });

    conn.ev.on('messages.update', (updates) => {
      for (const update of updates || []) {
        if (!isRevokeUpdate(update)) continue;
        notifyDeletedMessage(conn, update).catch((e) => {
          console.error(`[${BOT_ID}] Anti-delete handler failed: ${e.message}`);
        });
      }
    });
  } finally {
    connecting = false;
  }
}

// one presence timer for the whole process (the old code stacked a new one on every reconnect)
setInterval(async () => {
  try {
    if (getConfigSync().ALWAYS_ONLINE && sock?.user && sock.ws?.readyState === 1) await sock.sendPresenceUpdate('available');
  } catch (e) {
    console.error(`[${BOT_ID}] Presence error: ${e.message}`);
  }
}, 10000);

// ------------------------------------------------------------------ http (health + dashboard)

const app = express();
const port = process.env.PORT || 5000;

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'dashboard.html')));
app.get('/health', (req, res) => res.send('ok'));

app.get('/status', (req, res) => {
  const cfg = getConfigSync();
  const online = botState.state === 'open';
  res.json({
    app: 'MBUVI MD',
    uptimeMs: Date.now() - global.startTime,
    deployMs: Date.now() - global.deployTime,
    deployTime: global.deployTime,
    totalBots: 1,
    onlineBots: online ? 1 : 0,
    bots: [{
      botId: BOT_ID,
      owner: cfg.OWNER_NUMBER || ownerEnv || 'not set',
      state: botState.state,
      connectedAt: botState.connectedAt,
      sessionVar: 'SESSION_ID',
      sessionHint: 'single session',
    }],
  });
});

// ------------------------------------------------------------------ boot + shutdown

async function initConfig() {
  try {
    await loadConfig();
  } catch (e) {
    console.error(`[DB] Config load failed (${e.message}); running on defaults and retrying in background.`);
    const t = setInterval(async () => {
      try {
        await loadConfig();
        clearInterval(t);
        say('[db] config loaded');
        if (ownerEnv) await seedFromEnv(BOT_ID, {}, ownerEnv);
      } catch (_) {}
    }, 15000);
  }
}

async function main() {
  app.listen(port, '0.0.0.0', () => say(`[boot] listening on port ${port}`));

  const sessionBase64 = (process.env.SESSION_ID || process.env.SESSION_ID_1 || '').trim();
  ownerEnv = (process.env.OWNER_NUMBER || process.env.OWNER_1 || '').trim();

  await initConfig();

  // Seed fresh deployments from their host config. Once an owner is saved from WhatsApp,
  // the database value remains authoritative across restarts.
  if (ownerEnv) await seedFromEnv(BOT_ID, {}, ownerEnv);
  ensureDeployTime().then((t) => { global.deployTime = t; }).catch(() => {});

  while (!authCtx) {
    try {
      authCtx = await loadAuth({ sessionBase64, logger, localDir: LOCAL_AUTH_DIR });
    } catch (e) {
      console.error(`[Auth] Could not load session state (${e.message}); retrying in 5s`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  if (!authCtx.state.creds.me && !sessionBase64) {
    say('[boot] no SESSION_ID and no saved session: running health check only');
    return;
  }

  await connectToWA();
}

async function shutdown(signal) {
  say(`[boot] ${signal}: saving session and stopping`);
  try { await Promise.race([authCtx?.flush(), new Promise((r) => setTimeout(r, 8000))]); } catch (e) { console.error(`[Shutdown] flush failed: ${e.message}`); }
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e?.message || e));

main().catch((e) => console.error(`[Fatal] ${e.stack || e.message}`));
