
function downloaderUrl() {
  const url = String(process.env.YTDL_API_URL || '').trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('The downloader is not configured. Set YTDL_API_URL to the address of your downloader API.');
  }
  return url;
}

module.exports = { downloaderUrl };
