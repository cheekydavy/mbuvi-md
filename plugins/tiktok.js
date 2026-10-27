const { cmd, commands } = require('../command');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const TIKTOK_DOWNLOADER_API_URL = process.env.YTDL_API_URL || 'https://mbuviapis-38abf30c998a.herokuapp.com';
const tempDir = path.join(__dirname, '../temp');
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

cmd({
  pattern: 'tiktok',
  desc: 'Download a TikTok video or audio with selection',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('Please provide a TikTok video URL, e.g., .tiktok https://www.tiktok.com/@user/video/123');

    const urlPattern = /^https?:\/\/(www\.tiktok\.com\/@[\w.-]+\/video\/\d+|vm\.tiktok\.com\/[\w-]+|vt\.tiktok\.com\/[\w-]+)/;
    if (!urlPattern.test(q)) {
      return await reply('Invalid TikTok URL. Please ensure it\'s from www.tiktok.com or vm.tiktok.com!');
    }

    const apiUrl = `${TIKTOK_DOWNLOADER_API_URL}/api/tiktokurl?url=${encodeURIComponent(q)}`;
    const response = await axios.head(apiUrl, { timeout: 60000 });

    const thumbnail = response.headers['x-tiktok-thumbnail'] || 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg';
    const title = response.headers['x-tiktok-title'] || 'TikTok Media';

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🎧 Audio', id: `tiktok_audio_${q}` }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🎥 Video', id: `tiktok_video_${q}` }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: thumbnail },
      caption: `🎉 Found: *${title}*\n🔗 URL: ${q}\n\nPick an option to proceed!`,
      footer: '✨ Powered by Mbuvi Tech',
    }, { quoted });

  } catch (e) {
    console.log(`[TikTok Error] ${e.message}`);
    await reply(`❌ Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'tiktok_audio',
  desc: 'Download TikTok audio',
  category: 'media',
  dontAddCommandList: true,
  filename: __filename
},
async (conn, mek, m, { from, quoted, body }) => {
  try {
    const url = body.split('_')[2];
    if (!url) throw new Error('Invalid URL');

    const apiUrl = `${TIKTOK_DOWNLOADER_API_URL}/api/tiktoaudio?url=${encodeURIComponent(url)}`;

    const response = await axios({
      method: 'get',
      url: apiUrl,
      responseType: 'stream',
      timeout: 60000,
    });

    const timestamp = Date.now();
    const fileName = `tiktok_audio_${timestamp}.mp3`;
    const filePath = path.join(tempDir, fileName);
    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    await require('../lib/msg').sendMedia(
      conn, from, 'audio', filePath,
      `✅ TikTok audio downloaded!\n\n✨ Powered by Mbuvi Tech`,
      quoted,
      { mimetype: 'audio/mpeg', fileName: `tiktok_audio_${timestamp}.mp3` }
    );

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.log(`[TikTok Audio Error] ${e.message}`);
    await conn.sendMessage(from, { text: `❌ Failed to download audio: ${e.message}` }, { quoted });
  }
});

cmd({
  pattern: 'tiktok_video',
  desc: 'Download TikTok video',
  category: 'media',
  dontAddCommandList: true,
  filename: __filename
},
async (conn, mek, m, { from, quoted, body }) => {
  try {
    const url = body.split('_')[2];
    if (!url) throw new Error('Invalid URL');

    const apiUrl = `${TIKTOK_DOWNLOADER_API_URL}/api/tiktokurl?url=${encodeURIComponent(url)}`;

    const response = await axios({
      method: 'get',
      url: apiUrl,
      responseType: 'stream',
      timeout: 60000,
    });

    const timestamp = Date.now();
    const fileName = `tiktok_video_${timestamp}.mp4`;
    const filePath = path.join(tempDir, fileName);
    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    await require('../lib/msg').sendMedia(
      conn, from, 'video', filePath,
      `✅ TikTok video downloaded!\n\n✨ Powered by Mbuvi Tech`,
      quoted
    );

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.log(`[TikTok Video Error] ${e.message}`);
    await conn.sendMessage(from, { text: `❌ Failed to download video: ${e.message}` }, { quoted });
  }
});
