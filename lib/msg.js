const fs = require('fs');

async function sms(conn, to, text, quoted = {}) {
  await conn.sendMessage(to, { text }, { quoted });
}

function trackDelivery(conn, sent, to, type) {
  const id = sent?.key?.id;
  if (!id || !conn?.ev) return;
  const started = Date.now();
  const done = () => {
    clearTimeout(timer);
    conn.ev.off('messages.update', onUpdate);
  };
  const onUpdate = (updates) => {
    for (const u of updates) {
      if (u.key?.id !== id || !u.update?.status) continue;
      console.log(`[Delivery] ${type} ${id} to ${to} status=${u.update.status} after ${Date.now() - started}ms`);
      if (u.update.status >= 3) done();
    }
  };
  const timer = setTimeout(() => {
    done();
    console.log(`[Delivery] ${type} ${id} to ${to} no delivery ack after 120s`);
  }, 120000);
  conn.ev.on('messages.update', onUpdate);
}

async function sendMedia(conn, to, type, filePath, caption = '', quoted = {}, options = {}) {
  try {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }
    const fileStats = fs.statSync(filePath);
    if (fileStats.size === 0) {
      throw new Error(`File is empty: ${filePath}`);
    }
    console.log(`[SendMedia] Sending ${type} from ${filePath} (${fileStats.size} bytes)`);
    let sent;

    if (type === 'audio') {
      sent = await conn.sendMessage(to, {
        audio: { url: filePath },
        mimetype: 'audio/mpeg',
        fileName: options.fileName || filePath.split('/').pop(),
        ...options.contextInfo ? { contextInfo: options.contextInfo } : {}
      }, { quoted });
    } else if (type === 'video') {
      sent = await conn.sendMessage(to, {
        video: { url: filePath },
        mimetype: 'video/mp4',
        caption,
        fileName: options.fileName || filePath.split('/').pop()
      }, { quoted });
    } else if (type === 'document') {
      sent = await conn.sendMessage(to, {
        document: { url: filePath },
        mimetype: options.mimetype || 'application/octet-stream',
        fileName: options.fileName || 'document',
        caption
      }, { quoted });
    } else {
      throw new Error(`Unsupported media type: ${type}`);
    }
    console.log(`[SendMedia] Successfully sent ${type} to ${to} id=${sent?.key?.id}`);
    trackDelivery(conn, sent, to, type);
  } catch (e) {
    console.error(`[SendMedia Error] Failed to send ${type}: ${e.message}`);
    throw e;
  }
}

module.exports = { sms, sendMedia };
