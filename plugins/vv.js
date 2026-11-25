const { cmd } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

cmd({
  pattern: 'vv',
  desc: 'Decrypt a view-once photo or video and send it to your private chat',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, senderNumber, botId, reply }) => {
  try {
    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    if (!ctx?.quotedMessage) return await reply('📌 Reply to a view-once photo or video with `.vv`.');

    const qMsg = ctx.quotedMessage;

    const voInner =
      qMsg?.viewOnceMessage?.message ||
      qMsg?.viewOnceMessageV2?.message ||
      qMsg?.viewOnceMessageV2Extension?.message ||
      qMsg;

    let mediaType = null;
    let media = null;

    if (voInner?.imageMessage)      { mediaType = 'image'; media = voInner.imageMessage; }
    else if (voInner?.videoMessage) { mediaType = 'video'; media = voInner.videoMessage; }

    if (!media || !mediaType) {
      console.log(`[VV] ${botId} — no view-once media found in quoted message`);
      return await reply('❌ I could not find a view-once photo or video in that quoted message.');
    }

    const botSelfJid = conn.user.id.split(':')[0] + '@s.whatsapp.net';
    const botNum     = conn.user.id.split(':')[0].replace(/\D/g, '');

    const viewOnceSenderRaw = ctx.participant || from;
    const viewOnceSenderNum = viewOnceSenderRaw.split('@')[0].split(':')[0].replace(/\D/g, '');
    const chatLabel = from.endsWith('@g.us') ? 'group' : 'DM';

    console.log(`[VV] ${botId} — command sent by: +${senderNumber}`);
    console.log(`[VV] ${botId} — view-once originally from: +${viewOnceSenderNum} in ${chatLabel}`);
    console.log(`[VV] ${botId} — decrypted media (${mediaType}) sending to bot self-chat: +${botNum} (${botSelfJid})`);

    const stream = await downloadContentFromMessage(media, mediaType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    await conn.sendMessage(botSelfJid, {
      [mediaType]: buffer,
      caption: `👁  *View-once decrypted*\nFrom: +${viewOnceSenderNum}\nChat: ${chatLabel}`
    });

    console.log(`[VV] ${botId} — successfully delivered to +${botNum} self-chat`);

  } catch (e) {
    console.error(`[VV Error] ${botId} — ${e.message}`);
    await reply(`❌ I could not recover that view-once media: ${e.message}`);
  }
});
