const { cmd, commands } = require('../command');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const IG_DOWNLOADER_API_URL = process.env.YTDL_API_URL || 'https://mbuviapis-38abf30c998a.herokuapp.com';

const tempDir = path.join(__dirname, '../temp');
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

cmd({
  pattern: 'ig',
  desc: 'Download an Instagram Reel',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('Please provide an Instagram Reel URL, e.g., .ig https://www.instagram.com/reel/abc');

    const urlPattern = /^https?:\/\/(www\.)?(instagram\.com|instagr\.am)\/(reel|p)\/.+$/;
    if (!urlPattern.test(q)) {
      return await reply('Invalid Instagram URL. Please ensure it’s a Reel from instagram.com!');
    }

    const apiUrl = `${IG_DOWNLOADER_API_URL}/download/iglink?url=${encodeURIComponent(q)}`;
    await reply('⏳ Downloading Instagram Reel. Please wait...\n\n✨ Powered by Mbuvi Tech\nCredits: @mbuvi');

    const response = await axios({
      method: 'get',
      url: apiUrl,
      responseType: 'stream',
      timeout: 60000,
    });

    const timestamp = Date.now();
    const fileName = `ig_${timestamp}.mp4`;
    const filePath = path.join(tempDir, fileName);
    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    await require('../lib/msg').sendMedia(conn, from, 'video', filePath, `✅ Instagram Reel downloaded!\n\n✨ Powered by Mbuvi Tech\nCredits: @mbuvi`, quoted);

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.log(e);
    await reply(`❌ Failed to download: ${e.message}`);
  }
});
