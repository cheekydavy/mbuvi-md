
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { say } = require('./log');
const {
  initAuthCreds,
  BufferJSON,
  proto,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} = require('@whiskeysockets/baileys');
const { getPool, BOT_ID } = require('./database');

const AUTH_TABLE = 'bot_auth';
const SEP = '\u0000';
const CREDS_KEY = `creds${SEP}creds`;
const FLUSH_MS = Number(process.env.AUTH_FLUSH_MS) || 500;
const FLUSH_BATCH = 300;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const serialize = (v) => JSON.stringify(v, BufferJSON.replacer);

function revive(type, text) {
  try {
    let v = JSON.parse(text, BufferJSON.reviver);
    if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
    return v;
  } catch (e) {
    console.error(`[Auth] could not parse stored ${type} key: ${e.message}`);
    return undefined;
  }
}

function decodeSessionText(sessionBase64) {
  const text = Buffer.from(sessionBase64, 'base64').toString('utf-8');
  JSON.parse(text);
  return text;
}

async function loadFileAuth(sessionBase64, localDir) {
  if (!fs.existsSync(localDir)) fs.mkdirSync(localDir, { recursive: true });
  if (sessionBase64) {
    try {
      fs.writeFileSync(path.join(localDir, 'creds.json'), decodeSessionText(sessionBase64));
    } catch (e) {
      console.error(`[Auth] SESSION_ID is not valid: ${e.message}`);
    }
  }
  const { state, saveCreds } = await useMultiFileAuthState(localDir);
  say('[auth] using local session files (will not survive a Heroku restart)');
  return { mode: 'file', state, saveCreds, flush: async () => {} };
}

async function loadDbAuth(p, sessionBase64, logger) {
  await p.query(`
    CREATE TABLE IF NOT EXISTS ${AUTH_TABLE} (
      bot_id TEXT NOT NULL,
      type   TEXT NOT NULL,
      id     TEXT NOT NULL,
      value  TEXT NOT NULL,
      PRIMARY KEY (bot_id, type, id)
    )
  `);

  const [metaRes, credsRes] = await Promise.all([
    p.query(`SELECT value FROM ${AUTH_TABLE} WHERE bot_id = $1 AND type = '_meta' AND id = 'seed_hash'`, [BOT_ID]),
    p.query(`SELECT value FROM ${AUTH_TABLE} WHERE bot_id = $1 AND type = 'creds' AND id = 'creds'`, [BOT_ID]),
  ]);
  const storedHash = metaRes.rows[0]?.value || null;
  let credsText = credsRes.rows[0]?.value || null;

  if (sessionBase64) {
    const seedHash = sha256(sessionBase64);
    if (!credsText || storedHash !== seedHash) {
      let seedText = null;
      try {
        seedText = decodeSessionText(sessionBase64);
      } catch (e) {
        console.error(`[Auth] SESSION_ID is not valid: ${e.message}`);
      }
      if (seedText) {
        const client = await p.connect();
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM ${AUTH_TABLE} WHERE bot_id = $1`, [BOT_ID]);
          await client.query(
            `INSERT INTO ${AUTH_TABLE} (bot_id, type, id, value) VALUES ($1, 'creds', 'creds', $2), ($1, '_meta', 'seed_hash', $3)`,
            [BOT_ID, seedText, seedHash]
          );
          await client.query('COMMIT');
          credsText = seedText;
          say(storedHash ? '[auth] SESSION_ID changed: old session replaced' : '[auth] new session saved from SESSION_ID');
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }
    }
  }

  const creds = credsText ? JSON.parse(credsText, BufferJSON.reviver) : initAuthCreds();




  const mem = new Map();
  const loadStarted = Date.now();
  const allKeys = await p.query(
    `SELECT type, id, value FROM ${AUTH_TABLE} WHERE bot_id = $1 AND type NOT IN ('creds', '_meta')`,
    [BOT_ID]
  );
  for (const row of allKeys.rows) mem.set(`${row.type}${SEP}${row.id}`, row.value);
  say(`[auth] session ready (${mem.size} keys)`);


  const pending = new Map();
  let timer = null;
  let flushing = null;

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush().catch((e) => {
        console.error(`[Auth] flush failed, will retry: ${e.message}`);
        schedule();
      });
    }, FLUSH_MS);
  }

  function flush() {
    if (flushing) return flushing;
    if (!pending.size) return Promise.resolve();
    flushing = (async () => {
      try {
        while (pending.size) {
          const batch = [...pending.entries()].slice(0, FLUSH_BATCH);
          const up = { types: [], ids: [], vals: [] };
          const del = { types: [], ids: [] };
          for (const [k, v] of batch) {
            const cut = k.indexOf(SEP);
            const type = k.slice(0, cut);
            const id = k.slice(cut + 1);
            if (v === null) {
              del.types.push(type);
              del.ids.push(id);
            } else {
              up.types.push(type);
              up.ids.push(id);
              up.vals.push(typeof v === 'string' ? v : serialize(creds));
            }
          }
          if (up.ids.length) {
            await p.query(
              `INSERT INTO ${AUTH_TABLE} (bot_id, type, id, value)
               SELECT $1::text, u.t, u.i, u.v FROM unnest($2::text[], $3::text[], $4::text[]) AS u(t, i, v)
               ON CONFLICT (bot_id, type, id) DO UPDATE SET value = EXCLUDED.value`,
              [BOT_ID, up.types, up.ids, up.vals]
            );
          }
          if (del.ids.length) {
            await p.query(
              `DELETE FROM ${AUTH_TABLE} a USING unnest($2::text[], $3::text[]) AS d(t, i)
               WHERE a.bot_id = $1 AND a.type = d.t AND a.id = d.i`,
              [BOT_ID, del.types, del.ids]
            );
          }

          for (const [k, v] of batch) if (pending.get(k) === v) pending.delete(k);
        }
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  const store = {
    get: async (type, ids) => {
      const out = {};
      for (const id of ids) {
        const text = mem.get(`${type}${SEP}${id}`);
        if (text !== undefined) {
          const v = revive(type, text);
          if (v !== undefined) out[id] = v;
        }
      }
      return out;
    },
    set: async (data) => {
      for (const type in data) {
        for (const id in data[type]) {
          const value = data[type][id];
          const k = `${type}${SEP}${id}`;
          if (value) {
            const text = serialize(value);
            mem.set(k, text);
            pending.set(k, text);
          } else {
            mem.delete(k);
            pending.set(k, null);
          }
        }
      }
      schedule();
    },
  };

  return {
    mode: 'db',
    state: { creds, keys: makeCacheableSignalKeyStore(store, logger) },
    saveCreds: async () => {
      pending.set(CREDS_KEY, {});
      schedule();
    },
    flush: async () => {
      if (timer) { clearTimeout(timer); timer = null; }
      await flush();
    },
  };
}

async function loadAuth({ sessionBase64, logger, localDir = './temp/auth_local' }) {
  const p = getPool();


  if (!p || process.env.AUTH_MODE === 'file') return loadFileAuth(sessionBase64, localDir);
  return loadDbAuth(p, sessionBase64, logger);
}

module.exports = { loadAuth };
