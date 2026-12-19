const { cmd } = require('../command');
const { downloadMediaMessage, normalizeMessageContent } = require('@whiskeysockets/baileys');
const { getConfig } = require('../lib/database');

function describe(message) {
  let content = message || {};
  const wrappers = [];
  for (let i = 0; i < 6; i++) {
    const wrapper = [
      'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
      'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
    ].find((name) => content[name]?.message);
    if (!wrapper) break;
    wrappers.push(wrapper);
    content = content[wrapper].message;
  }
  const types = Object.keys(content).filter((name) => name !== 'messageContextInfo');
  const mediaType = content.imageMessage ? 'image' :
    content.videoMessage ? 'video' : content.ptvMessage ? 'ptv' : null;
  const media = mediaType && content[`${mediaType}Message`];
  const mediaKey = media?.mediaKey;
  const mediaKeyBytes = typeof mediaKey === 'string'
    ? Buffer.from(mediaKey, 'base64').length
    : (mediaKey?.length || 0);
  return {
    wrappers,
    types,
    mediaType,
    media,
    mediaKeyBytes,
    hasUrl: !!media?.url,
    hasDirectPath: !!media?.directPath,
    hasFileLength: !!media?.fileLength,
  };
}

function usableMedia(message) {
  const content = normalizeMessageContent(message) || message || {};
  const mediaType = content.imageMessage ? 'image' :
    (content.videoMessage || content.ptvMessage) ? 'video' : null;
  const media = mediaType === 'image' ? content.imageMessage :
    content.videoMessage || content.ptvMessage;
  return { content, mediaType, media };
}

async function getOwnerJid(conn, botId) {
  try {
    const cfg = await getConfig(botId || conn.botId);
    const ownerNumber = String(cfg?.OWNER_NUMBER || '').replace(/\D/g, '');
    if (ownerNumber) return `${ownerNumber}@s.whatsapp.net`;
  } catch (e) {
    console.error(`[VV] ${botId} — could not read configured owner number: ${e.message}`);
  }
  const botNumber = String(conn.user?.id || '').split(':')[0].replace(/\D/g, '');
  return botNumber ? `${botNumber}@s.whatsapp.net` : null;
}

async function getSenderLabel(conn, message, ctx, from) {
  const key = message?.key || {};
  if (key.fromMe) {
    let ownJid = conn.user?.id || '';
    if (ownJid.endsWith('@lid')) {
      try { ownJid = await global.resolveLid?.(ownJid, conn, conn._sessionPath) || ownJid; } catch (_) {}
    }
    if (ownJid.endsWith('@s.whatsapp.net')) {
      const number = ownJid.split('@')[0].split(':')[0].replace(/\D/g, '');
      if (number) return `+${number}`;
    }
    return 'This bot';
  }
  const isGroup = String(from || '').endsWith('@g.us');
  const candidates = isGroup
    ? [key.participantAlt, ctx?.participantAlt, key.participant, ctx?.participant]
    : [key.remoteJidAlt, ctx?.remoteJidAlt, key.participantAlt, ctx?.participantAlt, key.remoteJid, ctx?.participant, from];
  for (let jid of candidates) {
    if (!jid) continue;
    if (jid.endsWith('@lid')) {
      try { jid = await global.resolveLid?.(jid, conn, conn._sessionPath) || jid; } catch (_) {}
    }
    if (jid.endsWith('@s.whatsapp.net')) {
      const number = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
      if (number) return `+${number}`;
    }
  }
  return 'Unknown WhatsApp contact';
}

async function notifyOwnerOfError(conn, botId, from, stanzaId, errorText) {
  console.error(`[VV Error] ${botId} — id=${stanzaId || '?'} chat=${from || '?'} reason=${errorText}`);
  const ownerJid = await getOwnerJid(conn, botId);
  if (!ownerJid) {
    console.error(`[VV Error] ${botId} — cannot notify owner because neither OWNER_NUMBER nor bot number is available`);
    return;
  }
  const source = from?.endsWith('@g.us') ? 'group' : 'private chat';
  await conn.sendMessage(ownerJid, {
    text: `⚠️ *.vv failed*\nReason: ${errorText}\nSource: ${source}\nMessage ID: ${stanzaId || 'unknown'}`,
  }).catch((e) => console.error(`[VV Error] ${botId} — owner notification failed: ${e.message}`));
}

cmd({
  pattern: 'vv',
  desc: 'Recover a view-once photo or video and send it to your private chat',
  category: 'media',
  filename: __filename
}, async (conn, mek, m, { from, senderNumber, botId }) => {
 try {
  const ctx = mek?.message?.extendedTextMessage?.contextInfo;
  if (!ctx?.quotedMessage) {
    await notifyOwnerOfError(conn, botId, from, null, 'No quoted message was attached to the .vv command.');
    return;
  }

  const quotedKey = {
    remoteJid: from,
    id: ctx.stanzaId || mek.key.id,
    fromMe: false,
    participant: ctx.participant,
    participantAlt: ctx.participantAlt,
    remoteJidAlt: ctx.remoteJidAlt,
  };
  const quotedMessage = { key: quotedKey, message: ctx.quotedMessage };
  let selectedMessage = quotedMessage;
  let selected = usableMedia(quotedMessage.message);
  let source = 'quoted-message';
  const quotedInfo = describe(quotedMessage.message);



  if (!selected.media?.mediaKey) {
    const caches = [
      ['received-message-cache', global.getRecentViewOnceMessage],
      ['anti-delete-cache', global.getCachedMessageForVV],
    ];
    for (const [cacheName, getter] of caches) {
      const cachedMessage = getter?.(from, ctx.stanzaId);
      if (!cachedMessage?.message) {
        console.log(`[VV] ${botId} — ${cacheName} lookup id=${ctx.stanzaId || '?'} result=miss`);
        continue;
      }
      const cachedInfo = describe(cachedMessage.message);
      const cachedMedia = usableMedia(cachedMessage.message);
      const usable = !!cachedMedia.media?.mediaKey;
      console.log(`[VV] ${botId} — ${cacheName} lookup id=${ctx.stanzaId || '?'} types=${cachedInfo.types.join(',') || 'none'} wrappers=${cachedInfo.wrappers.join(',') || 'none'} mediaKeyBytes=${cachedInfo.mediaKeyBytes} url=${cachedInfo.hasUrl} directPath=${cachedInfo.hasDirectPath} usable=${usable}`);
      if (usable) {
        selectedMessage = cachedMessage;
        selected = cachedMedia;
        source = cacheName;
        break;
      }
    }
  }

  console.log(`[VV] ${botId} — quote id=${ctx.stanzaId || '?'} chat=${from} source=${source} types=${quotedInfo.types.join(',') || 'none'} wrappers=${quotedInfo.wrappers.join(',') || 'none'} mediaType=${quotedInfo.mediaType || 'none'} mediaKeyBytes=${quotedInfo.mediaKeyBytes} url=${quotedInfo.hasUrl} directPath=${quotedInfo.hasDirectPath} fileLength=${quotedInfo.hasFileLength}`);

  if (!selected.mediaType || !selected.media) {
    console.warn(`[VV] ${botId} — unsupported quoted payload id=${ctx.stanzaId || '?'}; normalized content types=${selected.content ? Object.keys(selected.content).join(',') : 'none'}`);
    await notifyOwnerOfError(conn, botId, from, ctx.stanzaId, 'The quoted message did not contain a view-once photo or video.');
    return;
  }
  const selectedInfo = describe(selectedMessage.message);
  if (!selected.media.mediaKey || (typeof selected.media.mediaKey !== 'string' && selected.media.mediaKey.length === 0)) {
    console.error(`[VV] ${botId} — no usable media key id=${ctx.stanzaId || '?'} source=${source} mediaType=${selected.mediaType} keyBytes=${selectedInfo.mediaKeyBytes} url=${selectedInfo.hasUrl} directPath=${selectedInfo.hasDirectPath} fileLength=${selected.media.fileLength || 'unknown'}`);
    await notifyOwnerOfError(conn, botId, from, ctx.stanzaId, 'No usable media key was present in the quoted message or either bot cache.');
    return;
  }

  const ownerJid = await getOwnerJid(conn, botId);
  if (!ownerJid) {
    console.error(`[VV Error] ${botId} — no owner destination is configured`);
    return;
  }
  const senderLabel = await getSenderLabel(conn, selectedMessage, ctx, from);
  const chatLabel = from.endsWith('@g.us') ? 'group' : 'DM';
  console.log(`[VV] ${botId} — download start id=${selectedMessage.key?.id || ctx.stanzaId || '?'} source=${source} mediaType=${selected.mediaType} keyBytes=${selectedInfo.mediaKeyBytes} commandBy=+${senderNumber}`);

  const buffer = await downloadMediaMessage(selectedMessage, 'buffer', {}, {
    logger: conn.logger,
    reuploadRequest: (failedMessage) => conn.updateMediaMessage(failedMessage),
  });
  if (!buffer?.length) throw new Error('Baileys returned an empty media buffer');

  await conn.sendMessage(ownerJid, {
    [selected.mediaType]: buffer,
    caption: `👁 *View-once recovered*\nFrom: ${senderLabel}\nChat: ${chatLabel}`
  });
  console.log(`[VV] ${botId} — download success id=${selectedMessage.key?.id || ctx.stanzaId || '?'} bytes=${buffer.length} deliveredTo=${ownerJid}`);
 } catch (e) {
  console.error(`[VV Error] ${botId} — id=${mek?.message?.extendedTextMessage?.contextInfo?.stanzaId || '?'} source=processing error=${e.message} status=${e.status || e.output?.statusCode || 'unknown'}`);
  await notifyOwnerOfError(conn, botId, from, mek?.message?.extendedTextMessage?.contextInfo?.stanzaId, e.message);
 }
});
