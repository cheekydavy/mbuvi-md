const axios = require('axios');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const yts = require('yt-search');
const NodeID3 = require('node-id3');
const { say } = require('./log');

const YTDOWNLOADER_API_URL = process.env.YTDL_API_URL || 'https://mbuviapis-38abf30c998a.herokuapp.com';

// Reuse TCP/TLS connections to the downloader API instead of re-handshaking on every request.
const apiAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

// ------------------------------------------------------------------ search cache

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

// ------------------------------------------------------------------ temp dir + downloaded-file cache

const tempDir = path.join(__dirname, '../temp');
const cacheDir = path.join(tempDir, 'cache');
fs.mkdirSync(cacheDir, { recursive: true });

const CACHE_TTL_MS = (Number(process.env.YTDL_CACHE_TTL_SEC) || 900) * 1000;
const CACHE_MAX_FILE_BYTES = 64 * 1024 * 1024;
const CACHE_MAX_TOTAL_BYTES = (Number(process.env.YTDL_CACHE_MAX_MB) || 200) * 1024 * 1024;

function cleanDir(dir, maxAgeMs) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return; }
  for (const name of names) {
    const p = path.join(dir, name);
    try {
      const st = fs.statSync(p);
      if (st.isFile() && Date.now() - st.mtimeMs >= maxAgeMs) fs.unlinkSync(p);
    } catch (_) {}
  }
}

// the in-memory index starts empty, so anything left over from a previous process is garbage
cleanDir(cacheDir, 0);
cleanDir(tempDir, 30 * 60 * 1000);

// key -> { path, fileName, size, expiresAt }
const fileCache = new Map();

function dropEntry(key) {
  const entry = fileCache.get(key);
  fileCache.delete(key);
  if (entry) fs.unlink(entry.path, () => {});
}

function trimCache() {
  const now = Date.now();
  let total = 0;
  for (const [key, entry] of fileCache) {
    if (entry.expiresAt <= now || !fs.existsSync(entry.path)) dropEntry(key);
    else total += entry.size;
  }
  if (total <= CACHE_MAX_TOTAL_BYTES) return;
  const byExpiry = [...fileCache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt);
  for (const [key, entry] of byExpiry) {
    if (total <= CACHE_MAX_TOTAL_BYTES) break;
    total -= entry.size;
    dropEntry(key);
  }
}

setInterval(() => {
  trimCache();
  cleanDir(tempDir, 30 * 60 * 1000);
}, 5 * 60 * 1000).unref();

// Every caller gets its own hard link, so a plugin that deletes its file after sending
// never removes the cached copy (or the copy another request is still sending).
function handout(entry) {
  const dest = path.join(tempDir, `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${entry.fileName}`);
  try {
    fs.linkSync(entry.path, dest);
  } catch (_) {
    fs.copyFileSync(entry.path, dest);
  }
  return { filePath: dest, fileName: entry.fileName };
}

// ------------------------------------------------------------------ helpers

const inflightDownloads = new Map();

const isValidYouTubeUrl = (url) => {
  return /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/(watch\?v=|shorts\/|embed\/)?[A-Za-z0-9_-]{11}(\?[^\s"'`$\\;|<>(){}]*)?$/.test(url);
};

function extractVideoId(url) {
  const m = String(url).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|youtube\.com\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
  return m ? m[1] : null;
}

function sanitizeForFilename(str) {
  const clean = str.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return clean || 'audio';
}

function isHardError(reason) {
  return /http status: 3\d\d|http status: 4\d\d/.test(reason);
}

async function readErrorBody(stream) {
  try {
    let text = '';
    for await (const chunk of stream) {
      text += chunk.toString();
      if (text.length > 2000) break;
    }
    try {
      const j = JSON.parse(text);
      return j.details ? `${j.error} (${String(j.details).slice(-200)})` : (j.error || text);
    } catch (_) {
      return text.slice(0, 200);
    }
  } catch (_) {
    return '';
  }
}

// ------------------------------------------------------------------ search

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

// ------------------------------------------------------------------ download

async function fetchThumbnail(url) {
  try {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000 });
    return Buffer.from(res.data);
  } catch (e) {
    console.log(`[ID3] Thumbnail fetch failed: ${e.message}`);
    return null;
  }
}

function embedID3Tags(filePath, meta, thumbBuffer) {
  try {
    const tags = {
      title: meta.title || 'Unknown',
      artist: meta.author || 'Unknown',
      album: meta.author || 'Unknown',
    };
    if (thumbBuffer) {
      tags.image = {
        mime: 'image/jpeg',
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: thumbBuffer
      };
    }
    const success = NodeID3.write(tags, filePath);
    console.log(success ? `[ID3] Tags embedded: ${meta.title}` : `[ID3] Tag write returned false for: ${filePath}`);
  } catch (e) {
    console.log(`[ID3] Failed to embed tags: ${e.message}`);
  }
}

async function _doDownload(type, url, quality, meta) {
  const started = Date.now();
  const ext = type === 'audio' ? 'mp3' : 'mp4';
  const wantTags = type === 'audio' && !!meta;

  // We embed the cover art ourselves from the search result, so the API can skip its own
  // (slow) thumbnail download + convert + embed step.
  const fast = wantTags && meta.thumbnail ? '&fast=1' : '';
  const apiUrl = `${YTDOWNLOADER_API_URL}/download/${type}?song=${encodeURIComponent(url)}&quality=${encodeURIComponent(quality)}${fast}`;
  console.log(`[YTDL Download] Hitting API: ${apiUrl}`);

  // fetch the cover while the API is busy downloading
  const thumbPromise = fast ? fetchThumbnail(meta.thumbnail) : Promise.resolve(null);

  let response;
  try {
    response = await axios({
      method: 'get',
      url: apiUrl,
      responseType: 'stream',
      timeout: 600000,
      httpsAgent: apiAgent,
    });
  } catch (e) {
    let detail = e.message;
    if (e.response?.data?.on) {
      const body = await readErrorBody(e.response.data);
      if (body) detail = `${detail}: ${body}`;
    }
    throw new Error(detail);
  }

  const contentDisposition = response.headers['content-disposition'] || '';
  let cleanName = '';
  const cdMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
  if (cdMatch) {
    cleanName = sanitizeForFilename(cdMatch[1].replace(/['"]/g, '').trim());
    if (!cleanName.endsWith(`.${ext}`)) cleanName += `.${ext}`;
  }
  if (!cleanName || cleanName === `.${ext}`) {
    const fallbackName = meta?.title ? sanitizeForFilename(meta.title) : `audio_${started}`;
    cleanName = `${fallbackName}.${ext}`;
  }

  const masterPath = path.join(cacheDir, `${crypto.randomBytes(6).toString('hex')}_${cleanName}`);
  try {
    await pipeline(response.data, fs.createWriteStream(masterPath));

    const size = fs.statSync(masterPath).size;
    if (size === 0) throw new Error('Downloaded file is empty');

    if (wantTags) embedID3Tags(masterPath, { title: meta.title, author: meta.author }, await thumbPromise);

    const finalSize = fs.statSync(masterPath).size;
    say(`[yt] ${type} ready: ${cleanName} (${(finalSize / 1048576).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
    const ttl = finalSize > CACHE_MAX_FILE_BYTES ? 30000 : CACHE_TTL_MS;
    return { path: masterPath, fileName: cleanName, size: finalSize, expiresAt: Date.now() + ttl };
  } catch (e) {
    fs.unlink(masterPath, () => {});
    throw e;
  }
}

async function downloadYouTube(type, url, quality, meta = null) {
  if (!isValidYouTubeUrl(url)) throw new Error(`Invalid YouTube URL: ${url}`);

  const key = `${type}::${extractVideoId(url) || url}::${quality}`;

  const hit = fileCache.get(key);
  if (hit && hit.expiresAt > Date.now() && fs.existsSync(hit.path)) {
    console.log(`[YTDL Download] Cache hit: ${key}`);
    return handout(hit);
  }

  let promise = inflightDownloads.get(key);
  if (promise) {
    console.log(`[YTDL Download] Joining in-flight download: ${key}`);
  } else {
    trimCache(); // make room before adding, never between a download finishing and its callers linking the file
    promise = _doDownload(type, url, quality, meta)
      .then((entry) => { fileCache.set(key, entry); return entry; })
      .finally(() => inflightDownloads.delete(key));
    inflightDownloads.set(key, promise);
  }

  try {
    return handout(await promise);
  } catch (e) {
    console.log(`[YTDL Download Error] Failed: ${e.message}`);
    throw new Error(`Download failed: ${e.message}`);
  }
}

module.exports = { searchYouTube, downloadYouTube };
