const { cmd, commands } = require('../command');
const { downloadYouTube } = require('../lib/ytdl');
const { resolveVideo } = require('../lib/ytlink');
const fs = require('fs');

cmd({
  pattern: 'video',
  desc: 'Download a video from YouTube with quality selection',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('Provide a video name or YouTube link, e.g., .video Not Like Us');

    const video = await resolveVideo(q, 'official');
    if (!video) return await reply('Could not find that video on YouTube.');

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '240p', id: `video_240p_${encodeURIComponent(video.url)}` }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '360p', id: `video_360p_${encodeURIComponent(video.url)}` }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '480p', id: `video_480p_${encodeURIComponent(video.url)}` }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '720p', id: `video_720p_${encodeURIComponent(video.url)}` }) },
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: video.thumbnail },
      caption: `*${video.title}*\n${video.author} | ${video.duration}\n\nChoose quality:`,
      footer: 'Mbuvi Tech',
    }, { quoted });

  } catch (e) {
    console.log(`[Video Error] ${e.message}`);
    await reply(`Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'video_',
  desc: 'Download video in selected quality',
  category: 'media',
  dontAddCommandList: true
},
async (conn, mek, m, { from, reply, quoted, body }) => {
  try {
    const decodedBody = decodeURIComponent(body);
    const fullPart = decodedBody.substring('video_'.length);
    const quality = fullPart.substring(0, fullPart.indexOf('_'));
    const encodedUrl = fullPart.substring(fullPart.indexOf('_') + 1);
    if (!encodedUrl || !quality) throw new Error('Invalid URL or quality');
    const url = decodeURIComponent(encodedUrl);

    if (!url.match(/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)/)) {
      throw new Error('Invalid YouTube URL');
    }

    const { filePath } = await downloadYouTube('video', url, quality);
    await require('../lib/msg').sendMedia(conn, from, 'video', filePath, '', quoted);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.log(`[Video Download Error] ${e.message}`);
    await reply(`Failed to download: ${e.message}`);
  }
});
