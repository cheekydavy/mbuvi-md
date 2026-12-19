const { say } = require('./lib/log');
const {
  default: makeWASocket,
  DisconnectReason,
  fetchLatestWaWebVersion,
  Browsers,
  downloadMediaMessage,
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
const MAX_MSG_AGE_SEC = Number(process.env.MAX_MSG_AGE_SEC || 0);
const DEBUG_BTN = !!process.env.DEBUG_BTN;
const DEBUG_ANTIDELETE = process.env.DEBUG_ANTIDELETE === '1';
const LOG_MESSAGES = process.env.LOG_MESSAGES === '1';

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
      new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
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


const plugins = fs.readdirSync(path.join(__dirname, 'plugins')).filter((f) => f.endsWith('.js'));
for (const file of plugins) require(`./plugins/${file}`);

const commandMap = new Map();
for (const c of commands) {
  if (c.pattern && !commandMap.has(c.pattern)) commandMap.set(c.pattern, c);
  if (Array.isArray(c.alias)) for (const a of c.alias) if (!commandMap.has(a)) commandMap.set(a, c);
}
say(`[boot] bot "${BOT_ID}" starting, ${commands.length} commands loaded`);


const DEDUP_TTL_MS = 10000;
const recentMessageIds = new Map();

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
const recentViewOnceCache = new Map();
const VIEW_ONCE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const VIEW_ONCE_CACHE_MAX = 500;

function messageCacheKey(key = {}) {
  const jid = [key.remoteJidAlt, key.remoteJid].find((value) => value?.endsWith('@s.whatsapp.net')) ||
    key.remoteJid || key.remoteJidAlt;
  return jid && key.id ? `${jid}\u0000${key.id}` : '';
}

function cloneMessage(msg) {
  try { return structuredClone(msg); } catch (_) { return msg; }
}

function messageShape(message) {
  let content = message || {};
  const wrappers = [];
  for (let i = 0; i < 6; i++) {
    const wrapperName = [
      'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
      'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
    ].find((name) => content[name]?.message);
    if (!wrapperName) break;
    wrappers.push(wrapperName);
    content = content[wrapperName].message;
  }
  const contentTypes = Object.keys(content).filter((name) => name !== 'messageContextInfo');
  const mediaType = ['image', 'video', 'ptv', 'audio', 'document', 'sticker']
    .find((name) => content[`${name}Message`]);
  const media = mediaType && content[`${mediaType}Message`];
  const key = media?.mediaKey;
  const mediaKeyBytes = typeof key === 'string' ? Buffer.from(key, 'base64').length : (key?.length || 0);
  const text = content.conversation || content.extendedTextMessage?.text || media?.caption || '';
  return {
    wrappers,
    contentTypes,
    mediaType: mediaType || null,
    mediaKeyBytes,
    hasUrl: !!media?.url,
    hasDirectPath: !!media?.directPath,
    textLength: text.length,
  };
}

function rememberViewOnceMessage(msg) {
  if (!msg?.message || msg.key?.remoteJid === 'status@broadcast') return;
  const shape = messageShape(msg.message);
  if (!['image', 'video', 'ptv'].includes(shape.mediaType)) return;
  const cacheKey = messageCacheKey(msg.key);
  if (!cacheKey) return;
  const previous = recentViewOnceCache.get(cacheKey);
  if (previous && shape.mediaKeyBytes === 0) return;
  recentViewOnceCache.delete(cacheKey);
  recentViewOnceCache.set(cacheKey, { msg: cloneMessage(msg), at: Date.now() });
  console.log(`[VV] ${BOT_ID} — received-cache store id=${msg.key.id} chat=${msg.key.remoteJid} chatAlt=${msg.key.remoteJidAlt || 'none'} mediaType=${shape.mediaType} wrappers=${shape.wrappers.join(',') || 'none'} mediaKeyBytes=${shape.mediaKeyBytes} url=${shape.hasUrl} directPath=${shape.hasDirectPath}`);
  while (recentViewOnceCache.size > VIEW_ONCE_CACHE_MAX) {
    recentViewOnceCache.delete(recentViewOnceCache.keys().next().value);
  }
}

global.getRecentViewOnceMessage = (remoteJid, id) => {
  const cacheKey = messageCacheKey({ remoteJid, id });
  let entry = cacheKey && recentViewOnceCache.get(cacheKey);
  if (!entry && id) {
    const sameId = [...recentViewOnceCache.values()].filter((candidate) => candidate.msg?.key?.id === id);
    if (sameId.length === 1) entry = sameId[0];
    else if (sameId.length > 1) {
      entry = sameId.find((candidate) => candidate.msg?.key?.remoteJidAlt === remoteJid || candidate.msg?.key?.remoteJid === remoteJid);
    }
  }
  if (!entry) return null;
  if (Date.now() - entry.at > VIEW_ONCE_CACHE_TTL_MS) {
    recentViewOnceCache.delete(cacheKey);
    return null;
  }
  return cloneMessage(entry.msg);
};

function rememberForAntiDelete(msg) {
  if (!getConfigSync().ANTI_DELETE) {
    deletedMessageCache.clear();
    return;
  }
  if (!msg?.message || msg.key?.fromMe || msg.key?.remoteJid === 'status@broadcast') return;
  if (unwrapDeletedContent(msg.message).protocolMessage) {
    if (DEBUG_ANTIDELETE) console.log(`[AntiDelete] skip protocolMessage id=${msg.key?.id || '?'} chat=${msg.key?.remoteJid || '?'}`);
    return;
  }
  const cacheKey = messageCacheKey(msg.key);
  if (!cacheKey) return;
  const now = Date.now();
  for (const [key, entry] of deletedMessageCache) {
    if (now - entry.at > DELETED_CACHE_TTL_MS) deletedMessageCache.delete(key);
    else break;
  }
  const snapshot = cloneMessage(msg);
  const shape = messageShape(snapshot.message);
  deletedMessageCache.set(cacheKey, { msg: snapshot, at: now });
  if (DEBUG_ANTIDELETE) {
    console.log(`[AntiDelete] cached id=${msg.key.id} chat=${msg.key.remoteJid} chatAlt=${msg.key.remoteJidAlt || 'none'} types=${shape.contentTypes.join(',') || 'none'} mediaKeyBytes=${shape.mediaKeyBytes} textLength=${shape.textLength}`);
  }
  while (deletedMessageCache.size > DELETED_CACHE_MAX) deletedMessageCache.delete(deletedMessageCache.keys().next().value);
}

global.getCachedMessageForVV = (remoteJid, id) => {
  const exactKey = messageCacheKey({ remoteJid, id });
  let cacheKey = exactKey;
  let entry = exactKey && deletedMessageCache.get(exactKey);
  if (!entry && id) {
    const sameId = [...deletedMessageCache.entries()].filter(([, candidate]) => candidate.msg?.key?.id === id);
    if (sameId.length === 1) [cacheKey, entry] = sameId[0];
    else if (sameId.length > 1) {
      const addressMatch = sameId.filter(([, candidate]) =>
        candidate.msg?.key?.remoteJid === remoteJid || candidate.msg?.key?.remoteJidAlt === remoteJid
      );
      if (addressMatch.length === 1) [cacheKey, entry] = addressMatch[0];
    }
  }
  if (!entry) return null;
  if (Date.now() - entry.at > DELETED_CACHE_TTL_MS) {
    deletedMessageCache.delete(cacheKey);
    return null;
  }
  return cloneMessage(entry.msg);
};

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
  const key = item?.key || item?.update?.key;
  const revokeMessageKey = item?.update?.key;
  let lookupKey = key;
  if (key?.remoteJid?.endsWith('@lid') && !key.remoteJidAlt?.endsWith('@s.whatsapp.net')) {
    try {
      const resolved = await global.resolveLid(key.remoteJid, conn, conn._sessionPath);
      if (resolved?.endsWith('@s.whatsapp.net')) lookupKey = { ...key, remoteJidAlt: resolved };
    } catch (_) {}
  }
  let cacheKey = messageCacheKey(lookupKey);
  let cached = cacheKey && deletedMessageCache.get(cacheKey);
  let cacheMatch = cached ? 'exact' : 'miss';
  if (!cached && key?.id) {
    const byId = [...deletedMessageCache.entries()].filter(([, entry]) => entry.msg?.key?.id === key.id);
    const eventJids = new Set([
      key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt,
      lookupKey?.remoteJidAlt,
    ].filter(Boolean));
    const addressMatch = byId.filter(([, entry]) =>
      [
        entry.msg?.key?.remoteJid, entry.msg?.key?.remoteJidAlt,
        entry.msg?.key?.participant, entry.msg?.key?.participantAlt,
      ].some((jid) => eventJids.has(jid))
    );
    const candidate = addressMatch.length === 1 ? addressMatch[0] : byId.length === 1 ? byId[0] : null;
    if (candidate) {
      [cacheKey, cached] = candidate;
      cacheMatch = 'id-fallback';
    }
  }
  const featureOn = !!cfg.ANTI_DELETE;
  const ownerReady = !!cfg.OWNER_NUMBER;
  const shape = cached ? messageShape(cached.msg?.message) : null;
  const jidKind = (jid) => !jid ? 'none' : jid.endsWith('@lid') ? 'lid' : jid.endsWith('@s.whatsapp.net') ? 'phone' : jid.split('@')[1] || 'unknown';
  const eventKeyShape = key ? `participant=${jidKind(key.participant)} participantAlt=${jidKind(key.participantAlt)} remoteAlt=${jidKind(key.remoteJidAlt)} resolvedChat=${jidKind(lookupKey?.remoteJidAlt)}` : 'no-key';
  console.log(`[AntiDelete] revoke targetId=${key?.id || '?'} chat=${key?.remoteJid || '?'} revokeId=${revokeMessageKey?.id || '?'} ${eventKeyShape} feature=${featureOn ? 'on' : 'off'} owner=${ownerReady ? 'set' : 'missing'} cache=${cacheMatch}${shape ? ` types=${shape.contentTypes.join(',') || 'none'} mediaKeyBytes=${shape.mediaKeyBytes} textLength=${shape.textLength}` : ''}`);
  if (!featureOn || !ownerReady || !cached) return;
  deletedMessageCache.delete(cacheKey);

  const msg = cached.msg;
  const originalKey = msg.key || {};
  const chatJid = originalKey.remoteJid || '';
  let senderJid = originalKey.participantAlt || originalKey.remoteJidAlt ||
    originalKey.participant || chatJid;
  if (senderJid.endsWith('@lid')) {
    try {
      const resolved = await global.resolveLid(senderJid, conn, conn._sessionPath);
      if (resolved?.endsWith('@s.whatsapp.net')) senderJid = resolved;
    } catch (_) {}
  }
  let chatName = chatJid;
  if (chatJid.endsWith('@g.us')) {
    try { chatName = (await conn.groupMetadata(chatJid)).subject || chatJid; } catch (_) {}
  } else if (chatJid.endsWith('@lid')) {
    const chatPn = originalKey.remoteJidAlt;
    if (chatPn?.endsWith('@s.whatsapp.net')) chatName = `+${chatPn.split('@')[0].split(':')[0]}`;
    else {
      try {
        const resolved = await global.resolveLid(chatJid, conn, conn._sessionPath);
        if (resolved?.endsWith('@s.whatsapp.net')) chatName = `+${resolved.split('@')[0].split(':')[0]}`;
      } catch (_) {}
      if (chatName === chatJid) chatName = 'Private chat';
    }
  }
  const senderNumber = senderJid.endsWith('@s.whatsapp.net')
    ? `+${String(senderJid).split('@')[0].split(':')[0]}`
    : (senderJid.endsWith('@g.us') ? 'Unknown sender' : 'Unknown WhatsApp contact');
  const context = `🗑️ *Deleted message*\nFrom: ${senderNumber}\nChat: ${chatName}${chatJid.endsWith('@g.us') ? ` (${chatJid})` : ''}`;
  const ownerJid = `${cfg.OWNER_NUMBER.replace(/\D/g, '')}@s.whatsapp.net`;
  const content = unwrapDeletedContent(msg.message);
  const text = content.conversation || content.extendedTextMessage?.text ||
    content.imageMessage?.caption || content.videoMessage?.caption ||
    content.documentMessage?.caption || content.audioMessage?.caption ||
    content.buttonsMessage?.contentText || content.templateMessage?.hydratedTemplate?.hydratedContentText ||
    content.listMessage?.description || content.contactMessage?.displayName ||
    content.locationMessage?.name || content.locationMessage?.address || '';

  const mediaTypes = ['image', 'video', 'audio', 'document', 'sticker'];
  const mediaType = mediaTypes.find((type) => content[`${type}Message`]);
  if (mediaType) {
    try {
      const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
        logger,
        reuploadRequest: (failedMessage) => conn.updateMediaMessage(failedMessage),
      });
      if (!buffer.length) throw new Error('Downloaded media was empty');
      const payload = { [mediaType]: buffer };
      if (mediaType === 'image' || mediaType === 'video' || mediaType === 'document') {
        payload.caption = `${context}${text ? `\n\n${text}` : ''}`;
      } else {
        await conn.sendMessage(ownerJid, { text: context });
        if (text) await conn.sendMessage(ownerJid, { text });
      }
      await conn.sendMessage(ownerJid, payload);
      return;
    } catch (e) {
      console.error(`[${BOT_ID}] Could not recover deleted ${mediaType} ${originalKey.id}: ${e.message}`);
      await conn.sendMessage(ownerJid, {
        text: `${context}\n\n${text || `The deleted ${mediaType} could not be recovered.`}`,
      });
      return;
    }
  }

  const readable = text || content.pollCreationMessage?.name || content.pollCreationMessageV3?.name ||
    content.protocolMessage?.editedMessage?.conversation || '';
  const contentType = Object.keys(content).find((name) => name !== 'messageContextInfo') || 'message';
  await conn.sendMessage(ownerJid, {
    text: `${context}\n\n${readable || `[Deleted ${contentType}; no readable text was available.]`}`,
  });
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
  if (raw.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return raw.listResponseMessage.singleSelectReply.selectedRowId;
  }

  const idFromParams = (paramsJson) => {
    try {
      const params = JSON.parse(paramsJson);
      return params.id || params.selectedRowId || params.selected_row_id || params.rowId || params.row_id || null;
    } catch (e) {
      if (DEBUG_BTN) console.log(`[BTN-PROBE] paramsJson parse error: ${e.message}`);
      return null;
    }
  };

  if (raw.interactiveResponseMessage) {
    const ir = raw.interactiveResponseMessage;
    if (DEBUG_BTN) console.log(`[BTN-PROBE] interactiveResponseMessage: ${safeStringify(ir)}`);
    const nf = ir.nativeFlowResponseMessage;
    if (nf?.paramsJson) {
      const id = idFromParams(nf.paramsJson);
      if (id) return id;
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
        const id = idFromParams(val.nativeFlowResponseMessage.paramsJson);
        if (id) return id;
      }
    }
  }
  return null;
}

function unwrapMessage(m) {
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
  const rawSender = msg.key.fromMe ? conn.user.id :
    msg.key.participantAlt || msg.key.remoteJidAlt || msg.key.participant || msg.key.remoteJid;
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

  if (cfg.MODE === 'private' && !isOwner) return;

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
  rememberViewOnceMessage(msg);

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

  if (msg.messageStubType === 2 || msg.messageStubType === 'CIPHERTEXT') {
    if (LOG_MESSAGES) console.log(`[${BOT_ID}]   -> not readable yet, waiting for WhatsApp to resend it`);
    return;
  }

  if (key.id && isDuplicate(key.id, from, fromMe)) return;

  if (!msg.message) return;
  if (isStale(msg)) return;

  rememberForAntiDelete(msg);

  const cfg = getConfigSync();

  if (cfg.AUTO_READ && !fromMe) conn.readMessages([key]).catch(() => {});

  const buttonId = extractButtonId(msg);
  if (buttonId) return handleButton(conn, msg, buttonId, cfg);


  const body = getBody(msg);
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
  if (!body.startsWith(cfg.PREFIX)) {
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

  if (cfg.MODE === 'private' && !isOwner) return;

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


    const socketConfig = {
      logger,
      browser: Browsers.android('Chrome'),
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
          setState('loggedOut');
          return;
        }
        if (code === DisconnectReason.connectionReplaced) {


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

        handleMessage(conn, msg).catch((e) => console.error(`[${BOT_ID}] Message error: ${e.message}`));
      }
    });

    conn.ev.on('messages.update', (updates) => {
      for (const update of updates || []) {
        const stubType = update?.update?.messageStubType;
        if (stubType !== undefined && stubType !== null) {
          console.log(`[AntiDelete] messages.update stub=${stubType} recognized=${isRevokeUpdate(update)} id=${update?.key?.id || '?'} chat=${update?.key?.remoteJid || '?'}`);
        }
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


setInterval(async () => {
  try {
    if (getConfigSync().ALWAYS_ONLINE && sock?.user && sock.ws?.readyState === 1) await sock.sendPresenceUpdate('available');
  } catch (e) {
    console.error(`[${BOT_ID}] Presence error: ${e.message}`);
  }
}, 10000);



const app = express();
const port = process.env.PORT || 5000;

app.get('/', (req, res) => res.send('Mbuvi MD is running'));
app.get('/health', (req, res) => res.send('ok'));

app.get('/status', (req, res) => {
  res.json({ bots: [{ state: botState.state }] });
});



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
