const { Pool } = require('pg');

const TABLE = 'bot_config';
const KNOWN_KEYS = [
  'PREFIX',
  'OWNER_NUMBER',
  'ALWAYS_ONLINE',
  'ALIVE_MSG',
  'ALIVE_IMG',
  'DEPLOY_TIME'
];

const DEFAULTS = {
  PREFIX: '.',
  OWNER_NUMBER: '',
  ALWAYS_ONLINE: 'true',
  ALIVE_MSG: 'MBUVI MD is online!\nPowered by Mbuvi Tech',
};

let pool = null;

function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  }
  return pool;
}

async function ensureTable() {
  const p = getPool();
  if (!p) return;
  await p.query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      bot_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (bot_id, key)
    )
  `);
}

async function getAllFromDb(botId) {
  const p = getPool();
  if (!p) return {};
  try {
    await ensureTable();
    const res = await p.query(`SELECT key, value FROM ${TABLE} WHERE bot_id = $1`, [botId]);
    const out = {};
    for (const row of res.rows) out[row.key] = row.value;
    return out;
  } catch (e) {
    console.error(`[DB] getAllFromDb error (bot ${botId}):`, e.message);
    return {};
  }
}

async function seedFromEnv(botId, db, ownerNumber) {
  const p = getPool();
  if (!p) return;
  if (ownerNumber && (!db.OWNER_NUMBER || db.OWNER_NUMBER === '')) {
    try {
      await p.query(
        `INSERT INTO ${TABLE} (bot_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (bot_id, key) DO NOTHING`,
        [botId, 'OWNER_NUMBER', ownerNumber]
      );
    } catch (e) {
      console.error(`[DB] seed error (bot ${botId}):`, e.message);
    }
  }
}

async function getConfig(botId) {
  botId = botId || 'default';
  try {
    const db = await getAllFromDb(botId);
    const out = { ...DEFAULTS };
    for (const key of KNOWN_KEYS) {
      if (db[key] !== undefined && db[key] !== '') {
        out[key] = db[key];
      }
    }
    out.ALWAYS_ONLINE = out.ALWAYS_ONLINE === 'true' || out.ALWAYS_ONLINE === true;
    return out;
  } catch (e) {
    console.error(`[DB] getConfig error (bot ${botId}), using defaults: ${e.message}`);
    return {
      ...DEFAULTS,
      ALWAYS_ONLINE: true,
    };
  }
}

async function setVar(key, value, botId) {
  botId = botId || 'default';
  if (!KNOWN_KEYS.includes(key)) throw new Error(`Unknown config key: ${key}`);
  const p = getPool();
  if (!p) throw new Error('Database not configured (DATABASE_URL).');
  await ensureTable();
  await p.query(
    `INSERT INTO ${TABLE} (bot_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (bot_id, key) DO UPDATE SET value = $3`,
    [botId, key, String(value)]
  );
}

async function readEnv(botId) {
  try {
    const cfg = await getConfig(botId);
    return {
      PREFIX: cfg.PREFIX,
      ALWAYS_ONLINE: cfg.ALWAYS_ONLINE,
    };
  } catch (e) {
    console.error(`[DB] readEnv error (bot ${botId}), using defaults: ${e.message}`);
    return {
      PREFIX: DEFAULTS.PREFIX,
      ALWAYS_ONLINE: true,
    };
  }
}

module.exports = {
  getConfig,
  setVar,
  readEnv,
  seedFromEnv,
  ensureTable,
  KNOWN_KEYS,
  DEFAULTS,
  getPool,
  ensureDeployTime
};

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
