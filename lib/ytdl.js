const axios = require('axios');
const fs = require('fs');
const path = require('path');
const yts = require('yt-search');
const NodeID3 = require('node-id3');

const YTDOWNLOADER_API_URL = 'https://mbuviapis-38abf30c998a.herokuapp.com';

const searchCache = new Map();
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;

function getCachedSearch(query) {
  const entry = searchCache.get(query);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(query);
    return null;
  }
  return entry.result;
}

function setCachedSearch(query, result) {
  searchCache.set(query, { result, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
}

const inflightDownloads = new Map();

const tempDir = path.join(__dirname, '../temp');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

const isValidYouTubeUrl = (url) => {
  return /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/(watch\?v=|shorts\/|embed\/)?[A-Za-z0-9_-]{11}(\?.*)?$/.test(url);
};

function sanitizeForFilename(str) {
  return str.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'audio';
}

function isHardError(reason) {
  return /http status: 3\d\d|http status: 4\d\d/.test(reason);
}

async function searchYouTube(query, _attempt = 0) {
  const normQuery = query.trim().toLowerCase();

  if (_attempt === 0) {
    const cached = getCachedSearch(normQuery);
    if (cached) {
      console.log(`[YTS Search] Cache hit: ${query}`);
      return cached;
    }
  }

  try {
    console.log(`[YTS Search] Searching for: ${query}${_attempt > 0 ? ` (retry ${_attempt})` : ''}`);
    const searchResults = await yts(query);
    const video = searchResults.videos[0];

    if (!video) throw new Error('No videos found for the query');
    if (!isValidYouTubeUrl(video.url)) throw new Error(`Invalid YouTube URL: ${video.url}`);

    const result = {
      title: video.title,
      url: video.url,
      thumbnail: video.thumbnail,
      duration: video.duration.timestamp,
      views: video.views.toLocaleString(),
      author: video.author.name,
      ago: video.ago
    };

    setCachedSearch(normQuery, result);
    return result;
  } catch (e) {
    const reason = String(e.message || e);
    if (isHardError(reason)) {
      console.log(`[YTS Search Error] Hard error, not retrying: ${reason}`);
      throw new Error(`YouTube search failed: ${reason}`);
    }
    if (_attempt < 2) {
      console.log(`[YTS Search] Attempt ${_attempt + 1} failed (${reason}), retrying in 800ms...`);
      await new Promise(r => setTimeout(r, 800));
      return searchYouTube(query, _attempt + 1);
    }
    console.log(`[YTS Search Error] Failed after ${_attempt + 1} attempts: ${reason}`);
    throw new Error(`YouTube search failed: ${reason}`);
  }
}

async function embedID3Tags(filePath, meta) {
  try {
    const tags = {
      title: meta.title || 'Unknown',
      artist: meta.author || 'Unknown',
      album: meta.author || 'Unknown',
    };

    if (meta.thumbnailUrl) {
      const thumbResponse = await axios.get(meta.thumbnailUrl, { responseType: 'arraybuffer', timeout: 15000 });
      const thumbBuffer = Buffer.from(thumbResponse.data);
      tags.image = {
        mime: 'image/jpeg',
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: thumbBuffer
      };
    }

    const success = NodeID3.write(tags, filePath);
    if (success) {
      console.log(`[ID3] Tags embedded successfully: ${meta.title}`);
    } else {
      console.log(`[ID3] Tag write returned false for: ${filePath}`);
    }
  } catch (e) {
    console.log(`[ID3] Failed to embed tags: ${e.message}`);
  }
}

async function _doDownload(type, url, quality, meta) {
  const timestamp = Date.now();
  const ext = type === 'audio' ? 'mp3' : 'mp4';
  const apiUrl = `${YTDOWNLOADER_API_URL}/download/${type}?song=${encodeURIComponent(url)}&quality=${quality}&cb=${timestamp}`;
  console.log(`[YTDL Download] Hitting API: ${apiUrl}`);

  const response = await axios({
    method: 'get',
    url: apiUrl,
    responseType: 'stream',
    timeout: 600000,
  });

  const contentDisposition = response.headers['content-disposition'] || '';
  let cleanName = '';

  const cdMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
  if (cdMatch) {
    cleanName = cdMatch[1].replace(/['"]/g, '').trim();
    cleanName = sanitizeForFilename(cleanName);
    if (!cleanName.endsWith(`.${ext}`)) cleanName += `.${ext}`;
  }

  if (!cleanName || cleanName === `.${ext}`) {
    const fallbackName = meta?.title ? sanitizeForFilename(meta.title) : `audio_${timestamp}`;
    cleanName = `${fallbackName}.${ext}`;
  }

  const filePath = path.join(tempDir, `${timestamp}_${cleanName}`);
  const writer = fs.createWriteStream(filePath);
  response.data.pipe(writer);

  await new Promise((resolve, reject) => {
    writer.on('finish', resolve);
    writer.on('error', reject);
  });

  if (!fs.existsSync(filePath)) throw new Error('Download completed but file not found');

  const fileStats = fs.statSync(filePath);
  if (fileStats.size === 0) throw new Error('Downloaded file is empty');

  if (type === 'audio' && meta) {
    await embedID3Tags(filePath, {
      title: meta.title,
      author: meta.author,
      thumbnailUrl: meta.thumbnail
    });
  }

  return { filePath, fileName: cleanName };
}

async function downloadYouTube(type, url, quality, meta = null) {
  if (!isValidYouTubeUrl(url)) throw new Error(`Invalid YouTube URL: ${url}`);

  const key = `${type}::${url}::${quality}`;

  if (inflightDownloads.has(key)) {
    console.log(`[YTDL Download] Joining in-flight download: ${url}`);
    return inflightDownloads.get(key);
  }

  const promise = _doDownload(type, url, quality, meta).finally(() => {
    inflightDownloads.delete(key);
  });

  inflightDownloads.set(key, promise);

  try {
    return await promise;
  } catch (e) {
    console.log(`[YTDL Download Error] Failed: ${e.message}`);
    throw new Error(`Download failed: ${e.message}`);
  }
}

module.exports = { searchYouTube, downloadYouTube };
