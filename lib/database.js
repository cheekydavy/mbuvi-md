const { Pool } = require('pg');

const TABLE = 'bot_config';

// One app = one bot. BOT_ID only decides which rows in the shared tables belong to this bot.
// Default matches the first session of the original multi-session app, so an existing DB keeps working.
const BOT_ID = process.env.BOT_ID || 'bot_1';

const KNOWN_KEYS = [
  'PREFIX',
  'OWNER_NUMBER',
  'MODE',
  'ALWAYS_ONLINE',
  'AUTO_VIEW_STATUS',
  'AUTO_READ',
  'AUTO_TYPING',
  'ANTI_CALL',
  'ANTI_DELETE',
  'ALIVE_MSG',
  'ALIVE_IMG',
  'DEPLOY_TIME'
];

const BOOLEAN_KEYS = ['ALWAYS_ONLINE', 'AUTO_VIEW_STATUS', 'AUTO_READ', 'AUTO_TYPING', 'ANTI_CALL', 'ANTI_DELETE'];

const DEFAULTS = {
  PREFIX: '.',
  OWNER_NUMBER: '',
  MODE: 'public',
  ALWAYS_ONLINE: 'true',
  AUTO_VIEW_STATUS: 'true',
  AUTO_READ: 'false',
  AUTO_TYPING: 'false',
  ANTI_CALL: 'false',
  ANTI_DELETE: 'false',
  ALIVE_MSG: '',
  ALIVE_IMG: '',
};

let pool = null;

function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    const url = process.env.DATABASE_URL;
    const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    pool = new Pool({
      connectionString: url,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: Number(process.env.PG_POOL_MAX) || 4,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      keepAlive: true,
    });
    // Without this an idle connection killed by the server crashes the process.
    pool.on('error', (e) => console.error('[DB] idle client error:', e.message));
  }
  return pool;
}

let tableReady = null;

function ensureTable() {
  const p = getPool();
  if (!p) return Promise.resolve();
  if (!tableReady) {
    tableReady = p.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        bot_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (bot_id, key)
      )
    `).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

// ---- in-memory config: every read on the message path is served from here ----

let raw = {};
let cache = normalize({});

function normalize(rawValues) {
  const out = { ...DEFAULTS };
  for (const key of KNOWN_KEYS) {
    if (rawValues[key] !== undefined && rawValues[key] !== '') out[key] = rawValues[key];
  }
  // accept what a person might type straight into the database as well (on / yes / 1)
  for (const key of BOOLEAN_KEYS) out[key] = out[key] === true || ['true', 'on', 'yes', '1'].includes(String(out[key]).trim().toLowerCase());
  out.MODE = String(out.MODE).toLowerCase() === 'private' ? 'private' : 'public';
  return Object.freeze(out);
}

async function loadConfig() {
  const p = getPool();
  if (!p) {
    raw = {};
    cache = normalize(raw);
    return cache;
  }
  await ensureTable();
  const res = await p.query(`SELECT key, value FROM ${TABLE} WHERE bot_id = $1`, [BOT_ID]);
  const next = {};
  for (const row of res.rows) next[row.key] = row.value;
  raw = next;
  cache = normalize(raw);
  return cache;
}

function getConfigSync() {
  return cache;
}

// Kept async and with the old (botId) signature so plugins that `await getConfig(botId)` keep working.
async function getConfig() {
  return cache;
}

async function setVar(key, value) {
  if (!KNOWN_KEYS.includes(key)) throw new Error(`Unknown config key: ${key}`);
  const p = getPool();
  if (!p) throw new Error('Database not configured (DATABASE_URL).');
  await ensureTable();
  const str = String(value);
  // write-through: DB first, memory only after the write succeeded
  await p.query(
    `INSERT INTO ${TABLE} (bot_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (bot_id, key) DO UPDATE SET value = $3`,
    [BOT_ID, key, str]
  );
  raw = { ...raw, [key]: str };
  cache = normalize(raw);
}

async function readEnv() {
  return { PREFIX: cache.PREFIX, ALWAYS_ONLINE: cache.ALWAYS_ONLINE };
}

// Seed the owner from deployment config only when the database has no owner yet. This lets
// .setowner persist across restarts while still initializing fresh deployments from the host.
async function seedFromEnv(_botId, _db, ownerNumber) {
  const p = getPool();
  const owner = String(ownerNumber || '').replace(/\D/g, '');
  if (!p || !owner) return;
  if (raw.OWNER_NUMBER) return;
  try {
    await ensureTable();
    await p.query(
      `INSERT INTO ${TABLE} (bot_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (bot_id, key) DO UPDATE SET value = $3`,
      [BOT_ID, 'OWNER_NUMBER', owner]
    );
    raw = { ...raw, OWNER_NUMBER: owner };
    cache = normalize(raw);
  } catch (e) {
    console.error('[DB] seed error:', e.message);
  }
}

async function ensureDeployTime() {
  const p = getPool();
  if (!p) return global.startTime;
  try {
    await ensureTable();
    const res = await p.query(
      `SELECT value FROM ${TABLE} WHERE bot_id = $1 AND key = $2`,
      ['_system', 'DEPLOY_TIME']
    );
    if (res.rows.length > 0) {
      const t = parseInt(res.rows[0].value, 10);
      if (!isNaN(t)) return t;
    }
    const now = Date.now();
    await p.query(
      `INSERT INTO ${TABLE} (bot_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (bot_id, key) DO NOTHING`,
      ['_system', 'DEPLOY_TIME', String(now)]
    );
    return now;
  } catch (e) {
    console.error('[DB] ensureDeployTime error:', e.message);
    return global.startTime;
  }
}

module.exports = {
  BOT_ID,
  getConfig,
  getConfigSync,
  loadConfig,
  setVar,
  readEnv,
  seedFromEnv,
  ensureTable,
  ensureDeployTime,
  KNOWN_KEYS,
  BOOLEAN_KEYS,
  DEFAULTS,
  getPool,
};
