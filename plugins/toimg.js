
const { cmd } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const sharp = require('sharp');

cmd({
  pattern: 'toimg',
  desc: 'Convert a sticker to a photo (reply to a sticker)',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, reply }) => {
  try {

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    const stickerMsg = ctx?.quotedMessage?.stickerMessage || null;

    if (!stickerMsg) {
      return await reply(
        '📌  Reply to a *sticker* to convert it to a photo.\n\n' +
        '💡 The sticker must be a static or animated WA sticker.'
      );
    }

    console.log('[ToImg] Found sticker in contextInfo — downloading...');

    const stream = await downloadContentFromMessage(stickerMsg, 'sticker');
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    console.log(`[ToImg] Downloaded ${buffer.length} bytes — converting to JPEG...`);

    const imageBuffer = await sharp(buffer)
      .jpeg({ quality: 90 })
      .toBuffer();

    await conn.sendMessage(from, {
      image: imageBuffer,
      caption: `🖼️  Sticker converted to photo!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`
    }, { quoted: mek });

  } catch (e) {
    console.log(`[ToImg Error] ${e.message}`);
    await reply(`❌  Conversion failed: ${e.message}`);
  }
});
