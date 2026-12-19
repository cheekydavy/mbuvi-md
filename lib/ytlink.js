const yts = require('yt-search');
const { searchYouTube } = require('./ytdl');

const YT_LINK_RE = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s]+/i;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function parseYouTubeLink(text) {
  const match = String(text || '').match(YT_LINK_RE);
  if (!match) return null;

  let parsed;
  try {
    parsed = new URL(match[0].replace(/[)\]>.,!?]+$/, ''));
  } catch (_) {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;

  if (host === 'youtu.be') {
    id = parsed.pathname.split('/')[1];
  } else if (host === 'youtube.com') {
    if (parsed.pathname === '/watch') {
      id = parsed.searchParams.get('v');
    } else {
      const m = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?]+)/);
      if (m) id = m[1];
    }
  }

  if (!id || !VIDEO_ID_RE.test(id)) return null;
  return { id, url: `https://www.youtube.com/watch?v=${id}` };
}

async function getVideoByLink(link) {
  try {
    const v = await yts({ videoId: link.id });
    if (v && v.title) {
      return {
        title: v.title,
        url: link.url,
        thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg`,
        duration: v.duration?.timestamp || 'N/A',
        views: Number(v.views || 0).toLocaleString(),
        author: v.author?.name || 'YouTube',
        ago: v.ago || ''
      };
    }
  } catch (e) {
    console.log(`[YT Link] Metadata lookup failed for ${link.id}: ${e.message}`);
  }

  return {
    title: 'YouTube video',
    url: link.url,
    thumbnail: `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg`,
    duration: 'N/A',
    views: '0',
    author: 'YouTube',
    ago: ''
  };
}

async function resolveVideo(input, searchSuffix = '') {
  const link = parseYouTubeLink(input);
  if (link) {
    console.log(`[YT Link] Direct link detected, skipping search: ${link.id}`);
    return getVideoByLink(link);
  }
  return searchYouTube(`${input} ${searchSuffix}`.trim());
}

module.exports = { parseYouTubeLink, resolveVideo };
