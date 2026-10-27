/**
 * DB latency benchmark: Heroku Postgres vs Supabase (or any two Postgres URLs).
 *
 * Run it FROM THE DYNO so the numbers are what the bot will really see:
 *   heroku run -a <your-app> "node scripts/dbbench.js"
 * with these config vars set on the app:
 *   DATABASE_URL            Heroku Postgres (already there)
 *   SUPABASE_DATABASE_URL   Supabase connection string (try the pooler URL, port 6543, and the direct one)
 *
 * It only touches its own table (_bench_superx) and drops it at the end.
 */
const { Pool } = require('pg');

const N_SEQ = Number(process.env.BENCH_N) || 100;
const targets = [];
if (process.env.DATABASE_URL) targets.push(['DATABASE_URL', process.env.DATABASE_URL]);
if (process.env.SUPABASE_DATABASE_URL) targets.push(['SUPABASE_DATABASE_URL', process.env.SUPABASE_DATABASE_URL]);
if (process.env.BENCH_URL_3) targets.push(['BENCH_URL_3', process.env.BENCH_URL_3]);

if (!targets.length) {
  console.error('Set DATABASE_URL (and SUPABASE_DATABASE_URL) first.');
  process.exit(1);
}

function pct(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function stats(label, samples) {
  const s = [...samples].sort((a, b) => a - b);
  const avg = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    test: label,
    min: s[0].toFixed(1),
    p50: pct(s, 50).toFixed(1),
    p95: pct(s, 95).toFixed(1),
    p99: pct(s, 99).toFixed(1),
    max: s[s.length - 1].toFixed(1),
    avg: avg.toFixed(1),
  };
}

async function timed(fn) {
  const t = process.hrtime.bigint();
  await fn();
  return Number(process.hrtime.bigint() - t) / 1e6;
}

async function bench(name, url) {
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new Pool({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 4,
    keepAlive: true,
    connectionTimeoutMillis: 15000,
  });
  pool.on('error', () => {});
  const rows = [];

  try {
    const coldConnect = await timed(() => pool.query('SELECT 1'));
    console.log(`\n== ${name} ==  (cold connect + first query: ${coldConnect.toFixed(1)} ms)`);

    await pool.query('DROP TABLE IF EXISTS _bench_superx');
    await pool.query('CREATE TABLE _bench_superx (k TEXT PRIMARY KEY, v TEXT NOT NULL)');

    // 1. plain round trip (what a config read costs when it is NOT cached)
    const rtt = [];
    for (let i = 0; i < N_SEQ; i++) rtt.push(await timed(() => pool.query('SELECT 1')));
    rows.push(stats('SELECT 1 (round trip)', rtt));

    // 2. single-row upsert (setvar-style write)
    const single = [];
    for (let i = 0; i < N_SEQ; i++) {
      single.push(await timed(() => pool.query(
        'INSERT INTO _bench_superx (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v',
        [`k${i % 20}`, 'x'.repeat(200)]
      )));
    }
    rows.push(stats('upsert 1 row', single));

    // 3. batched upsert of 100 rows (what the session-key flush does)
    const batch = [];
    for (let i = 0; i < Math.max(20, N_SEQ / 5); i++) {
      const keys = Array.from({ length: 100 }, (_, j) => `b${j}`);
      const vals = keys.map(() => 'y'.repeat(300));
      batch.push(await timed(() => pool.query(
        `INSERT INTO _bench_superx (k, v) SELECT * FROM unnest($1::text[], $2::text[])
         ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v`,
        [keys, vals]
      )));
    }
    rows.push(stats('upsert 100 rows (1 query)', batch));

    // 4. read 50 rows by key list (what a cold key lookup costs)
    const lookup = [];
    const wanted = Array.from({ length: 50 }, (_, j) => `b${j}`);
    for (let i = 0; i < N_SEQ; i++) {
      lookup.push(await timed(() => pool.query('SELECT k, v FROM _bench_superx WHERE k = ANY($1::text[])', [wanted])));
    }
    rows.push(stats('read 50 rows by key', lookup));

    // 5. 20 concurrent round trips (burst of messages)
    const burst = [];
    for (let r = 0; r < 10; r++) {
      burst.push(await timed(() => Promise.all(Array.from({ length: 20 }, () => pool.query('SELECT 1')))));
    }
    rows.push(stats('20 parallel SELECT 1 (wall)', burst));

    console.table(rows);
  } catch (e) {
    console.error(`[${name}] benchmark failed: ${e.message}`);
  } finally {
    try { await pool.query('DROP TABLE IF EXISTS _bench_superx'); } catch (_) {}
    await pool.end().catch(() => {});
  }
}

(async () => {
  console.log(`Node ${process.version}, ${N_SEQ} samples per test, all times in ms`);
  for (const [name, url] of targets) await bench(name, url);
  console.log('\nLower is better. Compare p50 and p95 of "SELECT 1" and "upsert 100 rows".');
})();
