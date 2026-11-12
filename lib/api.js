/**
 * Address of the downloader API used by .play, .video, .tiktok, .ig and .fb.
 * It is deliberately NOT hard-coded: set YTDL_API_URL to your own deployment of the downloader service.
 */
function downloaderUrl() {
  const url = String(process.env.YTDL_API_URL || '').trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('The downloader is not configured. Set YTDL_API_URL to the address of your downloader API.');
  }
  return url;
}

module.exports = { downloaderUrl };
