const { cmd } = require('../command');
const { searchYouTube, downloadYouTube } = require('../lib/ytdl');
const yts = require('yt-search');
const { sendMedia } = require('../lib/msg');
const fs = require('fs');

const artistCache = new Map();
const ARTIST_CACHE_TTL_MS = 10 * 60 * 1000;

function getCachedArtist(key) {
  const entry = artistCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { artistCache.delete(key); return null; }
  return entry.songs;
}

function setCachedArtist(name, songs) {
  artistCache.set(name, { songs, expiresAt: Date.now() + ARTIST_CACHE_TTL_MS });
}

const inflightArtistSearches = new Map();

async function fetchArtistSongs(artistName) {
  const norm = encodeArtist(artistName);
  const cached = getCachedArtist(norm);
  if (cached) return cached;

  if (inflightArtistSearches.has(norm)) return inflightArtistSearches.get(norm);

  const promise = (async () => {
    const result = await yts(`${artistName} songs`);
    const seen = new Set();
    const songs = [];
    for (const v of result.videos) {
      if (/interview|reaction|review|compilation|playlist|mix|karaoke|lyrics video/i.test(v.title)) continue;
      const titleNorm = v.title.toLowerCase();
      if (seen.has(titleNorm)) continue;
      seen.add(titleNorm);
      songs.push({
        title: v.title,
        url: v.url,
        duration: v.duration.timestamp,
        author: v.author.name,
        thumbnail: v.thumbnail,
        views: v.views.toLocaleString(),
      });
      if (songs.length >= 10) break;
    }
    if (songs.length === 0) throw new Error(`No songs found for "${artistName}"`);
    setCachedArtist(norm, songs);
    return songs;
  })().finally(() => inflightArtistSearches.delete(norm));

  inflightArtistSearches.set(norm, promise);
  return promise;
}

function getSongsForArtist(artistName) {
  return getCachedArtist(encodeArtist(artistName));
}

cmd({
  pattern: 'artist',
  alias: ['ar'],
  desc: 'Browse and download songs by an artist. Usage: .artist <name>',
  category: 'media',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted, botId }) => {
  try {
    if (!q) return await reply('Provide an artist name.\nExample: .artist Konshens');

    const searchMsg = await conn.sendMessage(from, {
      text: `Searching for songs by *${q}*...`
    }, { quoted });

    let songs;
    try {
      songs = await fetchArtistSongs(q);
    } catch (e) {
      await conn.sendMessage(from, {
        text: `Could not find songs for *${q}*. Try a different spelling.`,
        edit: searchMsg.key
      });
      return;
    }

    await conn.sendMessage(from, {
      text: `Found *${songs.length}* songs for *${q}*.`,
      edit: searchMsg.key
    });

    const artistEnc = encodeArtist(q);

    const buttons = songs.map((song, idx) => ({
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({
        display_text: `${idx + 1}. ${song.title.length > 50 ? song.title.slice(0, 47) + '...' : song.title} (${song.duration})`,
        id: `artist_song_${idx}_${artistEnc}`
      })
    }));

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      text: `*Songs by ${q}*\n\nSelect a song to download:`,
      footer: 'Mbuvi Tech',
    }, { quoted: mek });

  } catch (e) {
    console.log(`[Artist Error] ${e.message}`);
    await reply(`Something went wrong: ${e.message}`);
  }
});

async function handleSongPick(conn, msg, { from, buttonId, quoted, botId }) {
  const parts = buttonId.split('_');
  const idx = parseInt(parts[2], 10);
  const artistEnc = parts.slice(3).join('_');
  const artistName = decodeArtist(artistEnc);

  const songs = getSongsForArtist(artistName);
  if (!songs || !songs[idx]) {
    await conn.sendMessage(from, { text: 'Session expired. Run .artist again.' }, { quoted: msg });
    return;
  }

  const song = songs[idx];

  const buttons = [
    {
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({
        display_text: 'Audio — MP3 192K',
        id: `artist_dl_audio_${idx}_${artistEnc}`
      })
    },
    {
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({
        display_text: 'Video — MP4 360p',
        id: `artist_dl_video_${idx}_${artistEnc}`
      })
    }
  ];

  const caption = [
    `*${song.title}*`,
    `Artist   : ${song.author}`,
    `Duration : ${song.duration}`,
    `Views    : ${song.views}`,
    '',
    'Choose a format to download:'
  ].join('\n');

  await conn.sendMessage(from, {
    interactiveButtons: buttons,
    ...(song.thumbnail ? { image: { url: song.thumbnail }, caption } : { text: caption }),
    footer: 'Mbuvi Tech',
  }, { quoted: msg });
}

async function handleDownload(conn, msg, { from, buttonId, quoted, botId }) {
  const parts = buttonId.split('_');
  const dlType = parts[2];
  const idx = parseInt(parts[3], 10);
  const artistEnc = parts.slice(4).join('_');
  const artistName = decodeArtist(artistEnc);

  const songs = getSongsForArtist(artistName);
  if (!songs || !songs[idx]) {
    await conn.sendMessage(from, { text: 'Session expired. Run .artist again.' }, { quoted: msg });
    return;
  }

  const song = songs[idx];
  const quality = dlType === 'audio' ? '192K' : '360p';

  try {
    const video = await searchYouTube(`${song.title} ${artistName} official`);
    const { filePath, fileName } = await downloadYouTube(dlType, video.url, quality, {
      title: video.title,
      author: video.author,
      thumbnail: video.thumbnail
    });

    if (dlType === 'audio') {
      await sendMedia(conn, from, 'audio', filePath, '', msg, { fileName });
      await conn.sendMessage(from, {
        text: `*${video.title}*\n${video.author} | ${video.duration}`
      }).catch(() => {});
    } else {
      await conn.sendMessage(from, {
        video: fs.readFileSync(filePath),
        mimetype: 'video/mp4',
        fileName,
        caption: `${video.title}\n${video.author} | ${video.duration}`,
      }, { quoted: msg });
    }

    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    console.log(`[Artist] Delivered ${dlType} at ${quality}: ${video.title}`);

  } catch (e) {
    console.log(`[Artist Download Error] ${e.message}`);
    await conn.sendMessage(from, { text: `Download failed: ${e.message}` }, { quoted: msg });
  }
}

function encodeArtist(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function decodeArtist(enc) {
  return enc.replace(/_/g, ' ');
}

module.exports = { handleSongPick, handleDownload };
