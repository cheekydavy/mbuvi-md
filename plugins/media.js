const { cmd } = require('../command');
const { downloadYouTube } = require('../lib/ytdl');
const { resolveVideo } = require('../lib/ytlink');
const { sendMedia } = require('../lib/msg');
const fs = require('fs');

cmd({
  pattern: 'play',
  alias: ['song'],
  desc: 'Download a song from YouTube and send as MP3',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('🎵 Please provide a song name or YouTube link, e.g., .play Not Like Us');

    const searchMsg = await conn.sendMessage(from, { text: `🔍 Searching for *${q}*...` }, { quoted });

    const video = await resolveVideo(q, 'official audio');
    if (!video) {
      await conn.sendMessage(from, {
        text: `❌ Could not find *${q}* on YouTube. Try another name!`,
        edit: searchMsg.key
      });
      return;
    }

    await conn.sendMessage(from, {
      text: `✅ Found *${video.title}* — downloading...`,
      edit: searchMsg.key
    });

    const { filePath, fileName } = await downloadYouTube('audio', video.url, '192K', {
      title: video.title,
      author: video.author,
      thumbnail: video.thumbnail
    });

    await sendMedia(conn, from, 'audio', filePath, '', quoted, { fileName });

    await conn.sendMessage(from, {
      text: `🎵 *${video.title}*\n👤 ${video.author} | ⏱️ ${video.duration}`,
      edit: searchMsg.key
    }).catch(() => {});

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  } catch (e) {
    console.log(`[Play Error] ${e.message}`);
    await reply(`❌ Failed to download: ${e.message}`);
  }
});
