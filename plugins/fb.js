const { cmd, commands } = require('../command');
const axios = require('axios');
const fs = require('fs');
const path = require('path');


const FB_DOWNLOADER_API_URL = process.env.YTDL_API_URL || 'https://mbuviapis-38abf30c998a.herokuapp.com';

const tempDir = path.join(__dirname, '../temp');
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

cmd({
  pattern: 'fb',
  desc: 'Download a video from Facebook',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('Please provide a Facebook video URL, e.g., .fb https://www.facebook.com/watch/?v=123');

    const urlPattern = /^https?:\/\/(www\.)?(facebook\.com|m\.facebook\.com|fb\.watch)\/.+$/;
    if (!urlPattern.test(q)) {
      return await reply('Invalid Facebook URL. Please ensure it’s from facebook.com, m.facebook.com, or fb.watch!');
    }

    const apiUrl = `${FB_DOWNLOADER_API_URL}/api/fburl?url=${encodeURIComponent(q)}`;
    await reply('⏳ Downloading Facebook video. Please wait...\n\n✨ Powered by Mbuvi Tech\nCredits: @mbuvi');

    const response = await axios({
      method: 'get',
      url: apiUrl,
      responseType: 'stream',
      timeout: 60000,
    });

    const timestamp = Date.now();
    let fileExt = '.mp4';
    if (response.headers['content-type'].includes('image')) {
      fileExt = '.jpg'; 
    }
    const fileName = `fb_${timestamp}${fileExt}`;
    const filePath = path.join(tempDir, fileName);
    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    const mediaType = fileExt === '.mp4' ? 'video' : 'image';
    await require('../lib/msg').sendMedia(conn, from, mediaType, filePath, `✅ Facebook ${mediaType} downloaded!\n\n✨ Powered by Mbuvi Tech\nCredits: @mbuvi`, quoted);

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.log(e);
    await reply(`❌ Failed to download: ${e.message}`);
  }
});
