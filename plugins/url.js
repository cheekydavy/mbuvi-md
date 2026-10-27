
const { cmd } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const axios = require('axios');
const FormData = require('form-data');

function resolveMedia(mek) {
  const ctx = mek?.message?.extendedTextMessage?.contextInfo;
  const qMsg = ctx?.quotedMessage;

  const cur = mek.message;
  if (cur?.imageMessage)    return { msg: cur.imageMessage,    type: 'image',    ext: 'jpg'  };
  if (cur?.videoMessage)    return { msg: cur.videoMessage,    type: 'video',    ext: 'mp4'  };
  if (cur?.audioMessage)    return { msg: cur.audioMessage,    type: 'audio',    ext: 'mp3'  };
  if (cur?.documentMessage) return { msg: cur.documentMessage, type: 'document', ext: 'bin'  };
  if (cur?.stickerMessage)  return { msg: cur.stickerMessage,  type: 'sticker',  ext: 'webp' };

  if (!qMsg) return null;
  if (qMsg.imageMessage)    return { msg: qMsg.imageMessage,    type: 'image',    ext: 'jpg'  };
  if (qMsg.videoMessage)    return { msg: qMsg.videoMessage,    type: 'video',    ext: 'mp4'  };
  if (qMsg.audioMessage)    return { msg: qMsg.audioMessage,    type: 'audio',    ext: 'mp3'  };
  if (qMsg.documentMessage) return { msg: qMsg.documentMessage, type: 'document', ext: 'bin'  };
  if (qMsg.stickerMessage)  return { msg: qMsg.stickerMessage,  type: 'sticker',  ext: 'webp' };

  return null;
}

async function uploadTo0x0(buffer, filename) {
  const form = new FormData();
  form.append('file', buffer, { filename });
  const res = await axios.post('https://0x0.st', form, {
    headers: form.getHeaders(),
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    timeout: 30000,
  });
  const url = res.data?.trim();
  if (!url?.startsWith('http')) throw new Error(`0x0.st bad response: ${url}`);
  return url;
}

async function uploadToUguu(buffer, filename) {
  const form = new FormData();
  form.append('files[]', buffer, { filename });
  const res = await axios.post('https://uguu.se/upload', form, {
    headers: form.getHeaders(),
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    timeout: 30000,
  });
  const url = res.data?.files?.[0]?.url;
  if (!url?.startsWith('http')) throw new Error(`uguu.se bad response: ${JSON.stringify(res.data)}`);
  return url;
}

async function uploadToTmpfiles(buffer, filename) {
  const form = new FormData();
  form.append('file', buffer, { filename });
  const res = await axios.post('https://tmpfiles.org/api/v1/upload', form, {
    headers: form.getHeaders(),
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    timeout: 30000,
  });
  const url = res.data?.data?.url;
  if (!url?.startsWith('http')) throw new Error(`tmpfiles bad response: ${JSON.stringify(res.data)}`);
  return url.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
}

async function uploadToAny(buffer, filename) {
  const hosts = [
    { name: '0x0.st',       fn: () => uploadTo0x0(buffer, filename)      },
    { name: 'uguu.se',      fn: () => uploadToUguu(buffer, filename)      },
    { name: 'tmpfiles.org', fn: () => uploadToTmpfiles(buffer, filename)  },
  ];

  const errors = [];
  for (const host of hosts) {
    try {
      console.log(`[URL] Trying ${host.name}...`);
      const url = await host.fn();
      console.log(`[URL] ✅ ${host.name} succeeded: ${url}`);
      return { url, host: host.name };
    } catch (e) {
      console.log(`[URL] ❌ ${host.name} failed: ${e.message}`);
      errors.push(`${host.name}: ${e.message}`);
    }
  }
  throw new Error(`All upload hosts failed:\n${errors.join('\n')}`);
}

cmd({
  pattern: 'url',
  alias: ['tourl', 'upload'],
  desc: 'Upload any media (image/video/audio/doc/sticker) and get a public URL',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, reply }) => {
  try {
    const media = resolveMedia(mek);
    if (!media) {
      return await reply(
        '📌  Send media with caption `.url` or reply to any media message.\n\n' +
        'Supports: *images, videos, audio, documents, stickers*'
      );
    }

    await reply('⏳  Uploading media, please wait...');

    const stream = await downloadContentFromMessage(media.msg, media.type);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    console.log(`[URL] Downloaded ${media.type} — ${buffer.length} bytes`);

    const filename = `mbuvi_${Date.now()}.${media.ext}`;
    const { url, host } = await uploadToAny(buffer, filename);

    await conn.sendMessage(from, {
      text:
        `🔗  *Public URL*\n\n` +
        `${url}\n\n` +
        `📦  Host: ${host}\n` +
        `📁  Type: ${media.type}\n` +
        `━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`
    }, { quoted: mek });

  } catch (e) {
    console.error(`[URL Error] ${e.message}`);
    await reply(`❌  Upload failed: ${e.message}`);
  }
});
