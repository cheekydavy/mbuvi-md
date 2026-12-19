const { cmd, commands } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { Sticker, StickerTypes } = require('wa-sticker-formatter');
const fluentFfmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const fs = require('fs').promises;
const path = require('path');

fluentFfmpeg.setFfmpegPath(ffmpegStatic);

cmd({
  pattern: 'sticker',
  desc: 'Convert photo or short video/GIF to sticker (caption .sticker OR reply)',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply }) => {
  try {
    let mediaType = null;
    let messageContent = null;

    if (quoted && quoted.message) {
      let qMsg = quoted.message;
      if (qMsg.extendedTextMessage?.contextInfo?.quotedMessage) qMsg = qMsg.extendedTextMessage.contextInfo.quotedMessage;
      if (qMsg.imageMessage) { mediaType = 'image'; messageContent = qMsg.imageMessage; }
      else if (qMsg.videoMessage) { mediaType = 'video'; messageContent = qMsg.videoMessage; }
    } else if (mek.message) {
      if (mek.message.imageMessage) { mediaType = 'image'; messageContent = mek.message.imageMessage; }
      else if (mek.message.videoMessage) { mediaType = 'video'; messageContent = mek.message.videoMessage; }
    }

    if (!mediaType || !messageContent) {
      return await reply('📌 Send image/video/GIF **with caption** `.sticker` **OR** reply to one');
    }

    if (mediaType === 'video' && messageContent.seconds > 20) {
      return await reply('❌ Video too long! Max 20 seconds.');
    }

    const stream = await downloadContentFromMessage(messageContent, mediaType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    console.log(`[Sticker Debug] Downloaded ${mediaType} → ${buffer.length} bytes`);

    let stickerMessage;

    if (mediaType === 'image') {
      const sticker = new Sticker(buffer, {
        pack: 'Mbuvi MD',
        author: 'Mbuvi Tech',
        type: StickerTypes.FULL,
        categories: ['🤖', '💖'],
        quality: 80,
      });
      stickerMessage = await sticker.toMessage();
    } else {
      const tempInput = path.join('/tmp', `vid-${Date.now()}.mp4`);
      const tempOutput = path.join('/tmp', `sticker-${Date.now()}.webp`);

      await fs.writeFile(tempInput, buffer);

      await new Promise((resolve, reject) => {
        fluentFfmpeg(tempInput)
          .inputOptions(['-fflags', '+genpts'])
          .outputOptions([
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2',
            '-r', '15',
            '-loop', '0',
            '-q:v', '25',
            '-preset', 'veryfast',
            '-an',
            '-vsync', '0'
          ])
          .output(tempOutput)
          .format('webp')
          .on('end', () => {
            console.log('[Sticker Debug] Video/GIF → Animated WebP SUCCESS');
            resolve();
          })
          .on('error', (err) => {
            console.log(`[FFmpeg Error] ${err.message}`);
            reject(err);
          })
          .run();
      });

      let stickerBuffer = await fs.readFile(tempOutput);
      if (stickerBuffer.length < 1000) throw new Error('Empty sticker generated');

      const finalSticker = new Sticker(stickerBuffer, {
        pack: 'Mbuvi MD',
        author: 'Mbuvi Tech',
        type: StickerTypes.FULL,
        categories: ['🤖', '💖'],
      });
      stickerMessage = await finalSticker.toMessage();

      await fs.unlink(tempInput).catch(() => {});
      await fs.unlink(tempOutput).catch(() => {});
    }

    await conn.sendMessage(from, stickerMessage, { quoted: mek });
    await reply('✅ Sticker created successfully!\n\nMbuvi MD\nPowered by Mbuvi Tech');

  } catch (e) {
    console.log(`[Sticker Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}\n\nMbuvi MD\nPowered by Mbuvi Tech`);
  }
});
